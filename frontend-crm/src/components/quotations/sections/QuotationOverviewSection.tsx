'use client';

import React, { useCallback, useEffect, useRef } from 'react';
import { useStartingQuoteStage } from '../quoteStageScorecard';
import { Box } from '@mui/material';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import { useFormContext, useWatch } from 'react-hook-form';

import {
    FormGrid,
    FormGridItem,
    FormSection,
    RhfTextField,
    RhfFormattedTextField,
    RhfSelect,
    RhfLookup,
    LockedField,
    LockedInputs,
    RhfMultiAutocomplete,
} from '@/components/forms';
import { useDropdownOptionsGetter } from '@/hooks/queries/useFormConfigs';
import { PRODUCT_CATEGORIES } from '@/types/lead.types';
import { useProductCategoryLineGuard } from '@/components/forms/rhf/useProductCategoryLineGuard';
import {
    QUOTE_COMPANIES,
    QUOTE_VALIDATION_PERIODS,
    QUOTE_TERMS_TEMPLATES,
    QUOTE_PAYMENT_TERMS,
    TERMS_TEMPLATE_DESCRIPTIONS,
    PAYMENT_TERMS_DESCRIPTIONS,
    optionDescriptionTemplate,
    type QuotationFormData,
} from '@/types/quotation.types';
import { useDropdownOptionMeta } from '@/hooks/queries/useFormConfigs';
import { useIssuingCompanyOptions } from '@/hooks/queries/useCompanySettings';

/** Select + its description stacked in one grid cell. */
const termsColumnSx = { display: 'flex', flexDirection: 'column', gap: 2.5 } as const;

type TemplateField = 'termsAndCondition' | 'paymentTerms';
type TemplateDescriptionField = 'termsAndConditionDescription' | 'paymentTermsDescription';

/**
 * Fills a description from the template of the option picked in its dropdown (Jira CRM-99). The template is the
 * option's description in Admin › Dropdowns, falling back to the built-in text.
 *
 * - The user picks an option: its template replaces the description. An option with no template clears text that
 *   was the previous option's template, and leaves text the user wrote.
 * - A new quotation that starts on a (default) option with an empty description gets that option's template.
 * - Loading a saved quotation (a form reset) never rewrites its stored description.
 */
function useTemplateDescription(
    selectField: TemplateField,
    descriptionField: TemplateDescriptionField,
    categoryKey: string,
    fallback: Readonly<Record<string, string>>,
    isNew: boolean,
) {
    const { control, setValue, getValues, watch } = useFormContext<QuotationFormData>();
    const optionMeta = useDropdownOptionMeta(categoryKey);
    const templateOf = useCallback((value: string | undefined) => optionDescriptionTemplate(optionMeta(value ?? ''), value, fallback), [optionMeta, fallback]);
    const selected = useWatch({ control, name: selectField });
    // The option last seen, so a pick can tell whether the text was the previous option's template.
    const previous = useRef(selected);

    useEffect(() => {
        const subscription = watch((values, { name, type }) => {
            const before = previous.current;
            const next = values[selectField] ?? '';
            previous.current = next;
            // Only the user's own pick: a reset (loading a record) or a programmatic change keeps the text.
            if (name !== selectField || type !== 'change' || next === before) return;
            const template = templateOf(next);
            const current = getValues(descriptionField) ?? '';
            if (!template && current.trim() && current !== templateOf(before)) return;
            if (current !== template) setValue(descriptionField, template, { shouldDirty: true, shouldValidate: true });
        });
        return () => subscription.unsubscribe();
    }, [watch, getValues, setValue, selectField, descriptionField, templateOf]);

    // A new quotation opens on the default option with no description yet: show that option's template.
    useEffect(() => {
        if (!isNew || !selected) return;
        if ((getValues(descriptionField) ?? '').trim()) return;
        const template = templateOf(selected);
        if (template) setValue(descriptionField, template, { shouldValidate: true });
    }, [isNew, selected, descriptionField, getValues, setValue, templateOf]);
}

export interface QuotationOverviewSectionProps {
    /** A quotation being created (an empty terms / payment description takes its option's template). */
    isNew?: boolean;
    /** A new quotation from an opportunity (CRM-284): Product Category is the opportunity's and can't be changed. */
    lockProductCategory?: boolean;
}

export function QuotationOverviewSection({ isNew = false, lockProductCategory = false }: QuotationOverviewSectionProps = {}) {
    const { control, setValue, getValues } = useFormContext<QuotationFormData>();
    const getOptions = useDropdownOptionsGetter('quotations');
    const productCategories = useWatch({ control, name: 'productCategory' }) ?? [];
    // Line items follow the Product Category (CRM-253): removing a category that still has lines asks first.
    const categoryGuard = useProductCategoryLineGuard();

    const quotationDate = useWatch({ control, name: 'quotationDate' });
    const validationPeriod = useWatch({ control, name: 'validationPeriod' });
    const quoteStage = useWatch({ control, name: 'quoteStage' });
    // A new quotation shows the stage the server will give it (the Draft option, whatever an admin renamed it to).
    const startingStage = useStartingQuoteStage();

    // ── Terms / Payment Terms descriptions follow their template dropdowns (CRM-99) ──
    useTemplateDescription('termsAndCondition', 'termsAndConditionDescription', 'quote_terms_template', TERMS_TEMPLATE_DESCRIPTIONS, isNew);
    useTemplateDescription('paymentTerms', 'paymentTermsDescription', 'quote_payment_terms', PAYMENT_TERMS_DESCRIPTIONS, isNew);

    // ── Issuing Company: the active companies of Admin › Company Details, read afresh (CRM-381) ──
    const companies = useIssuingCompanyOptions(QUOTE_COMPANIES);
    const company = useWatch({ control, name: 'company' });
    useEffect(() => {
        // A new quotation starting on a name that isn't one of our active companies takes the principal company.
        if (!isNew || !companies.principal || companies.options.includes(company)) return;
        setValue('company', companies.principal, { shouldValidate: true });
    }, [isNew, company, companies, setValue]);

    // ── Auto-calculate validUntil from quotationDate + validationPeriod ──────────
    useEffect(() => {
        if (!quotationDate) return;
        const days = parseInt(validationPeriod || '30', 10) || 30;
        const baseDate = new Date(quotationDate);
        if (isNaN(baseDate.getTime())) return;

        baseDate.setDate(baseDate.getDate() + days);
        const yyyy = baseDate.getFullYear();
        const mm = String(baseDate.getMonth() + 1).padStart(2, '0');
        const dd = String(baseDate.getDate()).padStart(2, '0');
        const computedDate = `${yyyy}-${mm}-${dd}`;

        if (getValues('validUntil') !== computedDate) {
            setValue('validUntil', computedDate, {
                shouldDirty: true,
                shouldValidate: true,
            });
        }
    }, [quotationDate, validationPeriod, getValues, setValue]);

    return (
        <Box sx={{ p: { xs: 2.5, md: 3.5 } }}>
            {categoryGuard.dialog}
            <FormSection icon={<ArticleOutlinedIcon />} label="OVERVIEW">
                <FormGrid columns={3}>
                    {/* ── Identity ── */}
                    {/* Same field, input and options as the opportunity's: it starts as the opportunity's, is locked on a new
                        quotation (CRM-284) and may be changed on edit and revise (CRM-253); the line items follow it. The
                        opportunity is never changed by it. */}
                    <LockedInputs locked={lockProductCategory}>
                        <RhfMultiAutocomplete<QuotationFormData>
                            name="productCategory"
                            label="Product Category"
                            required
                            hint={lockProductCategory ? 'From the opportunity' : `${productCategories.length} category selected`}
                            options={getOptions('shared_product_category', PRODUCT_CATEGORIES)}
                            placeholder="Search and select products..."
                            onBeforeChange={categoryGuard.onBeforeChange}
                        />
                    </LockedInputs>
                    <RhfSelect<QuotationFormData>
                        name="company"
                        label="Company"
                        required
                        options={companies.options}
                        keepOptions
                        placeholder="Select Issuing Company"
                        hint="Companies of Admin › Company Details"
                    />

                    {/* ── Validity: date + period → valid until ── */}
                    <RhfTextField<QuotationFormData>
                        name="quotationDate"
                        label="Quotation Date"
                        type="date"
                        required
                        slotProps={{ inputLabel: { shrink: true } }}
                    />
                    <RhfSelect<QuotationFormData>
                        name="validationPeriod"
                        label="Validation Period"
                        required
                        options={QUOTE_VALIDATION_PERIODS}
                        placeholder="Select Period"
                        hint="Default: 30 Days"
                    />
                    {/* Worked out from Quotation Date + Validation Period (effect above), so it can't be typed (CRM-285). */}
                    <LockedInputs locked>
                        <RhfTextField<QuotationFormData>
                            name="validUntil"
                            label="Valid Until"
                            type="date"
                            required
                            slotProps={{ inputLabel: { shrink: true } }}
                            hint="Date + validation period"
                        />
                    </LockedInputs>

                    {/* ── Workflow ── */}
                    {/* Read-only (CRM-246): set by the server from the opportunity's Sales Stage and newer quotations. */}
                    <LockedField
                        name="quoteStage"
                        label="Quote Stage"
                        value={(isNew ? startingStage : quoteStage) || startingStage}
                        hint="Set automatically from the opportunity's Sales Stage"
                    />
                    {/* Plain autocomplete of every active CRM user by name, no picker modal (Jira CRM-96, CRM-200); the user's full name is stored. */}
                    <RhfLookup<QuotationFormData>
                        name="preparedFor"
                        label="Prepared For"
                        required
                        lookupType="user"
                        userPool="people"
                        userValueField="name"
                        plain
                        placeholder="Type or select a user"
                        hint="CRM user the quote is prepared for"
                    />
                    <RhfLookup<QuotationFormData>
                        name="assignedTo"
                        label="Assigned to"
                        required
                        lookupType="user"
                        placeholder="Select Representative"
                        hint="Managing representative"
                    />
                </FormGrid>

                {/* ── Terms: each template picker sits directly above the description it fills ── */}
                <FormGrid columns={2} sx={{ mt: 3 }}>
                    <FormGridItem sx={termsColumnSx}>
                        <RhfSelect<QuotationFormData>
                            name="termsAndCondition"
                            label="Terms & Condition"
                            required
                            options={QUOTE_TERMS_TEMPLATES}
                            placeholder="Select Terms Template"
                            hint="Fills the description below"
                        />
                        {/* Keeps bold, italic, underline and lists (CRM-383), printed as written in the PDF Terms block. */}
                        <RhfFormattedTextField<QuotationFormData>
                            name="termsAndConditionDescription"
                            label="Terms & Condition Description"
                            placeholder="Detailed terms, commercial conditions, and delivery clauses..."
                        />
                    </FormGridItem>
                    <FormGridItem sx={termsColumnSx}>
                        <RhfSelect<QuotationFormData>
                            name="paymentTerms"
                            label="Payment Terms"
                            required
                            options={QUOTE_PAYMENT_TERMS}
                            placeholder="Select Payment Terms"
                            hint="Fills the description below"
                        />
                        {/* Keeps bold, italic, underline and lists (CRM-383), printed as written in the PDF Terms block. */}
                        <RhfFormattedTextField<QuotationFormData>
                            name="paymentTermsDescription"
                            label="Payment Terms Description"
                            placeholder="Milestone schedule, advance % and delivery breakdown..."
                        />
                    </FormGridItem>
                </FormGrid>
            </FormSection>
        </Box>
    );
}

export default QuotationOverviewSection;
