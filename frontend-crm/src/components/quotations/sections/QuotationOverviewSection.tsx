'use client';

import React, { useEffect, useRef } from 'react';
import { Box } from '@mui/material';
import { useFormContext, useWatch } from 'react-hook-form';

import {
    FormGrid,
    FormGridItem,
    SectionLabel,
    RhfTextField,
    RhfSelect,
    RhfLookup,
    RhfPercentageField,
} from '@/components/forms';
import {
    CUSTOM_PAYMENT_TERMS,
    QUOTE_STAGES,
    QUOTE_COMPANIES,
    QUOTE_VALIDATION_PERIODS,
    QUOTE_TERMS_TEMPLATES,
    QUOTE_PAYMENT_TERMS,
    TERMS_TEMPLATE_DESCRIPTIONS,
    PAYMENT_TERMS_DESCRIPTIONS,
    customPaymentTermsDescription,
    type QuotationFormData,
} from '@/types/quotation.types';
import { useDropdownOptionMeta } from '@/hooks/queries/useFormConfigs';
import { useIsCodedDefaultsHarvest } from '@/context/CodedFieldDefaultsContext';

/** 100 minus a typed percentage (`'40'` → `'60'`), or null when it isn't one from 0 to 100. */
function remainingPercent(value: string | undefined): string | null {
    const text = (value ?? '').trim();
    if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) > 100) return null;
    return String(Math.round((100 - Number(text)) * 100) / 100);
}

/** Select + its description stacked in one grid cell. */
const termsColumnSx = { display: 'flex', flexDirection: 'column', gap: 2.5 } as const;

export function QuotationOverviewSection() {
    // Template descriptions come from the admin-managed options (meta.description), falling back to the built-in text.
    const termsMeta = useDropdownOptionMeta('quote_terms_template');
    const paymentMeta = useDropdownOptionMeta('quote_payment_terms');
    const { control, setValue, getValues } = useFormContext<QuotationFormData>();

    const quotationDate = useWatch({ control, name: 'quotationDate' });
    const validationPeriod = useWatch({ control, name: 'validationPeriod' });
    const termsAndCondition = useWatch({ control, name: 'termsAndCondition' });
    const paymentTerms = useWatch({ control, name: 'paymentTerms' });
    const advancePercent = useWatch({ control, name: 'advancePercent' });
    const deploymentPercent = useWatch({ control, name: 'deploymentPercent' });
    const isCustomPayment = paymentTerms === CUSTOM_PAYMENT_TERMS;
    // The form builder's hidden copy shows the Custom percentages anyway, so their hints reach the builder.
    const harvest = useIsCodedDefaultsHarvest();

    // Track previous values so we only overwrite descriptions when user changes the dropdown selection
    const prevTermsRef = useRef(termsAndCondition);
    const prevPaymentTermsRef = useRef(paymentTerms);
    const prevAdvanceRef = useRef(advancePercent);
    const prevPercentsRef = useRef(`${advancePercent ?? ''}|${deploymentPercent ?? ''}`);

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

    // ── Auto-populate Terms & Conditions Description template ────────────────────
    useEffect(() => {
        if (termsAndCondition && termsAndCondition !== prevTermsRef.current) {
            const metaText = termsMeta(termsAndCondition)?.description;
            const template = typeof metaText === 'string' && metaText ? metaText : TERMS_TEMPLATE_DESCRIPTIONS[termsAndCondition];
            if (template) {
                setValue('termsAndConditionDescription', template, {
                    shouldDirty: true,
                    shouldValidate: true,
                });
            }
            prevTermsRef.current = termsAndCondition;
        }
    }, [termsAndCondition, setValue, termsMeta]);

    // ── Auto-populate Payment Terms Description template ─────────────────────────
    useEffect(() => {
        if (paymentTerms && paymentTerms !== prevPaymentTermsRef.current) {
            if (paymentTerms === CUSTOM_PAYMENT_TERMS) {
                // Custom: the description follows the two percentages (below).
                setValue('paymentTermsDescription', customPaymentTermsDescription(getValues('advancePercent'), getValues('deploymentPercent')), {
                    shouldDirty: true,
                });
            } else {
                // Any other option: no percentages are kept.
                if (getValues('advancePercent') || getValues('deploymentPercent')) {
                    setValue('advancePercent', '', { shouldDirty: true, shouldValidate: true });
                    setValue('deploymentPercent', '', { shouldDirty: true, shouldValidate: true });
                }
                const metaText = paymentMeta(paymentTerms)?.description;
                const template = typeof metaText === 'string' && metaText ? metaText : PAYMENT_TERMS_DESCRIPTIONS[paymentTerms];
                if (template) {
                    setValue('paymentTermsDescription', template, {
                        shouldDirty: true,
                        shouldValidate: true,
                    });
                }
            }
            prevPaymentTermsRef.current = paymentTerms;
        }
    }, [paymentTerms, setValue, getValues, paymentMeta]);

    // ── Custom payment terms: % on Deployment = 100 − % on Advance; the description follows both ──
    useEffect(() => {
        if (advancePercent === prevAdvanceRef.current) return;
        prevAdvanceRef.current = advancePercent;
        if (!isCustomPayment) return;
        const rest = remainingPercent(advancePercent);
        if (rest !== null && rest !== getValues('deploymentPercent')) {
            setValue('deploymentPercent', rest, { shouldDirty: true, shouldValidate: true });
        }
    }, [advancePercent, isCustomPayment, getValues, setValue]);

    useEffect(() => {
        const key = `${advancePercent ?? ''}|${deploymentPercent ?? ''}`;
        if (key === prevPercentsRef.current) return;
        prevPercentsRef.current = key;
        if (!isCustomPayment) return;
        const description = customPaymentTermsDescription(advancePercent, deploymentPercent);
        if (description) setValue('paymentTermsDescription', description, { shouldDirty: true, shouldValidate: true });
    }, [advancePercent, deploymentPercent, isCustomPayment, setValue]);

    return (
        <Box sx={{ p: { xs: 2.5, md: 3.5 } }}>
            <SectionLabel label="OVERVIEW" sx={{ mb: 3 }} />

            <FormGrid columns={3}>
                {/* ── Identity ── */}
                <RhfTextField<QuotationFormData>
                    name="quotationTitle"
                    label="Quotation Title"
                    required
                    placeholder="e.g. B-Softwares Enterprise Deal"
                    hint="Primary quote identifier"
                />
                <RhfTextField<QuotationFormData>
                    name="opportunity"
                    label="Opportunity"
                    required
                    disabled
                    hint="Parent Opportunity"
                />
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
                <RhfSelect<QuotationFormData>
                    name="quoteStage"
                    label="Quote Stage"
                    required
                    options={QUOTE_STAGES}
                    placeholder="Select Quote Stage"
                    hint="Default: Draft"
                />
                {/* The user preparing the quote picks their own name (Jira CRM-96); starts on the logged-in user. */}
                <RhfLookup<QuotationFormData>
                    name="preparedFor"
                    label="Prepared For"
                    required
                    lookupType="user"
                    placeholder="Select your name"
                    hint="Pick your own name"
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
                    {/* Custom: the split between advance and deployment (Jira CRM-98), adding up to 100. */}
                    {(isCustomPayment || harvest) && (
                        <FormGrid columns={2}>
                            <RhfPercentageField<QuotationFormData>
                                name="advancePercent"
                                label="% on Advance"
                                required
                                hint="Paid with the purchase order"
                                placeholder="e.g. 40"
                            />
                            <RhfPercentageField<QuotationFormData>
                                name="deploymentPercent"
                                label="% on Deployment"
                                required
                                hint="Together with advance: 100%"
                                placeholder="e.g. 60"
                            />
                        </FormGrid>
                    )}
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
