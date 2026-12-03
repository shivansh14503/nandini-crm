'use client';

import React, { useCallback, useEffect, useRef } from 'react';
import { useStartingQuoteStage } from '../quoteStageScorecard';
import { Box, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useFormContext, useWatch } from 'react-hook-form';

import {
    FIELD_MAX_LENGTH,
    FormGrid,
    FormGridItem,
    SectionLabel,
    RhfTextField,
    RhfSelect,
    RhfLookup,
    FormField,
    LockedField,
    RhfMultiAutocomplete,
} from '@/components/forms';
import { useDropdownOptionsGetter } from '@/hooks/queries/useFormConfigs';
import { PRODUCT_CATEGORIES } from '@/types/lead.types';
import { ProductCategoryChips } from '@/components/common/ProductCategoryChips';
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
    /** A new version being made by "Revise Quotation": Product Category is editable (Jira CRM-206). */
    revising?: boolean;
}

export function QuotationOverviewSection({ isNew = false, revising = false }: QuotationOverviewSectionProps = {}) {
    const { control, setValue, getValues } = useFormContext<QuotationFormData>();
    const getOptions = useDropdownOptionsGetter('quotations');
    const productCategories = useWatch({ control, name: 'productCategory' }) ?? [];

    const quotationDate = useWatch({ control, name: 'quotationDate' });
    const validationPeriod = useWatch({ control, name: 'validationPeriod' });
    const quoteStage = useWatch({ control, name: 'quoteStage' });
    // A new quotation shows the stage the server will give it (the Draft option, whatever an admin renamed it to).
    const startingStage = useStartingQuoteStage();

    // ── Terms / Payment Terms descriptions follow their template dropdowns (CRM-99) ──
    useTemplateDescription('termsAndCondition', 'termsAndConditionDescription', 'quote_terms_template', TERMS_TEMPLATE_DESCRIPTIONS, isNew);
    useTemplateDescription('paymentTerms', 'paymentTermsDescription', 'quote_payment_terms', PAYMENT_TERMS_DESCRIPTIONS, isNew);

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
            <SectionLabel label="OVERVIEW" sx={{ mb: 3 }} />

            <FormGrid columns={3}>
                {/* ── Identity ── */}
                {/* Read-only: copied from the opportunity when the quotation is saved (same field as on opportunities),
                    so it shows as the table's category pills, never as an input. A revision may change it (CRM-206):
                    same input and options as the opportunity's field; the opportunity itself is never changed. */}
                {revising ? (
                    <RhfMultiAutocomplete<QuotationFormData>
                        name="productCategory"
                        label="Product Category"
                        hint="Editable while revising"
                        options={getOptions('shared_product_category', PRODUCT_CATEGORIES)}
                        placeholder="Search and select products..."
                    />
                ) : (
                <FormField
                    name="productCategory"
                    label="Product Category"
                    hint="From the opportunity"
                    viewValue={<ProductCategoryChips values={productCategories} />}
                >
                    <Box
                        aria-readonly
                        sx={{
                            minHeight: 40,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1,
                            px: 1.5,
                            py: 0.75,
                            minWidth: 0,
                            borderRadius: '8px',
                            border: '1px solid var(--mui-palette-border-main)',
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                            cursor: 'default',
                            userSelect: 'none',
                        }}
                    >
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            {productCategories.length > 0 ? (
                                <ProductCategoryChips values={productCategories} />
                            ) : (
                                <Typography sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-text-muted)' }}>
                                    No product category
                                </Typography>
                            )}
                        </Box>
                        <LockOutlinedIcon sx={{ fontSize: 16, color: 'var(--mui-palette-text-muted)', flexShrink: 0 }} />
                    </Box>
                </FormField>
                )}
                <RhfSelect<QuotationFormData>
                    name="company"
                    label="Company"
                    required
                    options={QUOTE_COMPANIES}
                    placeholder="Select Issuing Company"
                    hint="Default: Nandini Infosystems"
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
                <RhfTextField<QuotationFormData>
                    name="validUntil"
                    label="Valid Until"
                    type="date"
                    required
                    slotProps={{ inputLabel: { shrink: true } }}
                    hint="Date + validation period"
                />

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
                <RhfTextField<QuotationFormData>
                    name="otherRef"
                    label="Other Ref."
                    placeholder="External PO, tender, or inquiry ref..."
                    fieldSize="md"
                    maxLength={FIELD_MAX_LENGTH.shortText}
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
                    <RhfTextField<QuotationFormData>
                        name="termsAndConditionDescription"
                        label="Terms & Condition Description"
                        multiline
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
                    <RhfTextField<QuotationFormData>
                        name="paymentTermsDescription"
                        label="Payment Terms Description"
                        multiline
                        placeholder="Milestone schedule, advance % and delivery breakdown..."
                    />
                </FormGridItem>
                <RhfTextField<QuotationFormData>
                    name="remarks"
                    label="Remarks"
                    multiline
                    placeholder="Internal or customer-facing quotation remarks..."
                />
            </FormGrid>
        </Box>
    );
}

export default QuotationOverviewSection;
