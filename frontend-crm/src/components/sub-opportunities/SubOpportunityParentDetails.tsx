'use client';

import React, { useEffect, useMemo } from 'react';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';
import { FormConfigProvider, WithoutFormConfig } from '@/context/FormConfigContext';
import { FormModeProvider, useFormMode } from '@/context/FormModeContext';
import { OpportunityBasicSection } from '@/components/opportunities/sections';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import type { OpportunityFormData } from '@/types/opportunity.types';
import type { SubOpportunityDetails, SubOpportunityLineItem, SubOpportunityTotals } from '@/types/subOpportunity.types';

export interface SubOpportunityParentDetailsProps {
    /** The parent's details: live while In Process, as they were at Mark as Closed Won once Closed Won. */
    details: SubOpportunityDetails;
    /** The sub-opportunity's own Product Category, lines and totals (shown where the form has them). */
    own: Partial<SubOpportunityTotals> & {
        productCategory?: string[];
        lineItems?: readonly Omit<SubOpportunityLineItem, 'id'>[];
    };
    /**
     * The sub-opportunity's own Invoice Details section (Invoice No / Invoice Date), shown where the opportunity has Billing
     * Details (CRM-656). It renders in the caller's form and mode (editable on the create / edit form), not in the
     * parent's view-only form, and takes none of the opportunity's Form Builder settings.
     */
    invoice?: React.ReactNode;
}

/**
 * The BASIC tab of a sub-opportunity: the parent opportunity's own form (Form Builder layout, custom fields) in view
 * mode, so every detail reads exactly as on the opportunity and nothing can be edited (CRM-473). Product Category and
 * Actual (Before Tax) are the sub-opportunity's own, and its own Invoice Details section takes the parent's Billing Details place
 * (CRM-656); the parent's Commission and Documentation are not shown (CRM-617), nor a Tally Serial Number card (the lines
 * show theirs).
 */
export function SubOpportunityParentDetails({ details, own, invoice }: SubOpportunityParentDetailsProps) {
    // The caller's own form and mode, for the Invoice Details section placed inside the parent's view-only form.
    const outerForm = useFormContext();
    const { mode: outerMode } = useFormMode();
    const values = useMemo(
        () =>
            ({
                ...details,
                ...own,
                lineItems: own.lineItems ?? [],
            }) as unknown as OpportunityFormData,
        [details, own],
    );
    const methods = useForm<OpportunityFormData>({ defaultValues: values });
    const { reset } = methods;
    useEffect(() => {
        reset(values);
    }, [reset, values]);

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="opportunities">
                <FormModeProvider mode="view">
                    <OpportunityBasicSection
                        asSubOpportunity
                        subOpportunityInvoice={
                            invoice && (
                                <WithoutFormConfig>
                                    <FormModeProvider mode={outerMode}>{outerForm ? <FormProvider {...outerForm}>{invoice}</FormProvider> : invoice}</FormModeProvider>
                                </WithoutFormConfig>
                            )
                        }
                    />
                    <DynamicModuleCustomFields module="opportunities" tabKey="basic" />
                    <DynamicModuleCustomFields module="opportunities" tabKey="line_items" />
                </FormModeProvider>
            </FormConfigProvider>
        </FormProvider>
    );
}
