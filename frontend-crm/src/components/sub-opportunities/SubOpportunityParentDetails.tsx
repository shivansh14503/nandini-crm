'use client';

import React, { useEffect, useMemo } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { FormModeProvider } from '@/context/FormModeContext';
import { OpportunityBasicSection } from '@/components/opportunities/sections';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import type { OpportunityFormData } from '@/types/opportunity.types';
import type { SubOpportunityDetails, SubOpportunityLineItem, SubOpportunityTotals } from '@/types/subOpportunity.types';

export interface SubOpportunityParentDetailsProps {
    /** The parent's details: live while In Process, as they were at Mark as Closed Won once Closed Won. */
    details: SubOpportunityDetails;
    /** The sub-opportunity's own Invoice No / Date, Product Category, lines and totals (shown where the form has them). */
    own: Partial<SubOpportunityTotals> & {
        invoiceNo?: string;
        invoiceDate?: string;
        productCategory?: string[];
        lineItems?: readonly Omit<SubOpportunityLineItem, 'id'>[];
    };
    /** Read-only values added to Billing Details after Invoice No / Date (the record page's Closed Won stamp, CRM-623). */
    billing?: React.ReactNode;
}

/**
 * The BASIC tab of a sub-opportunity: the parent opportunity's own form (Form Builder layout, custom fields) in view
 * mode, so every detail reads exactly as on the opportunity and nothing can be edited (CRM-473). Invoice No, Invoice
 * Date (in Billing Details, CRM-623), Product Category and Actual (Before Tax) are the sub-opportunity's own; the
 * parent's Commission and Documentation are not shown (CRM-617), nor a Tally Serial Number card (the lines show theirs).
 */
export function SubOpportunityParentDetails({ details, own, billing }: SubOpportunityParentDetailsProps) {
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
                    <OpportunityBasicSection asSubOpportunity subOpportunityBilling={billing} />
                    <DynamicModuleCustomFields module="opportunities" tabKey="basic" />
                    <DynamicModuleCustomFields module="opportunities" tabKey="line_items" />
                </FormModeProvider>
            </FormConfigProvider>
        </FormProvider>
    );
}
