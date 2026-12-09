'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { setStartingValues } from '@/components/forms/rhf/useDropdownDefaults';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { useQuotationSettings } from '@/hooks/queries/useQuotationSettings';
import type { FormConfigsPayload } from '@/types/formConfig.types';
import { PAYMENT_TERMS_DESCRIPTIONS, TERMS_TEMPLATE_DESCRIPTIONS, optionDescriptionTemplate, type QuotationFormData } from '@/types/quotation.types';
import { companyQuotationDefaults, type CompanyQuotationDefaultsDto, type QuotationSettingsDto } from '@/types/quotationSettings.types';
import { builtInDropdownDefaults, findCategory } from '@/utils/formConfig';

type Values = Partial<QuotationFormData>;

/** The quotation fields an issuing company can set a default for; terms fields bring their template's text along. */
const COMPANY_FIELDS: readonly {
    field: 'validationPeriod' | 'termsAndCondition' | 'paymentTerms';
    key: keyof Pick<CompanyQuotationDefaultsDto, 'validationPeriod' | 'termsTemplate' | 'paymentTerms'>;
    description?: { field: 'termsAndConditionDescription' | 'paymentTermsDescription'; categoryKey: string; fallback: Readonly<Record<string, string>> };
}[] = [
    { field: 'validationPeriod', key: 'validationPeriod' },
    {
        field: 'termsAndCondition',
        key: 'termsTemplate',
        description: { field: 'termsAndConditionDescription', categoryKey: 'quote_terms_template', fallback: TERMS_TEMPLATE_DESCRIPTIONS },
    },
    {
        field: 'paymentTerms',
        key: 'paymentTerms',
        description: { field: 'paymentTermsDescription', categoryKey: 'quote_payment_terms', fallback: PAYMENT_TERMS_DESCRIPTIONS },
    },
];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Pure: the fields to change when the Issuing Company becomes `company` (from `previous`). Each field takes the company's
 * default; a field the company has none for goes back to the Form Builder default only while it still holds the
 * previous company's default. A terms description follows its template while it is empty or still the old template's
 * text (the rule the form uses when the user picks a template). `skip` names fields to leave alone.
 */
export function issuingCompanyChanges(
    settings: QuotationSettingsDto | null | undefined,
    configs: FormConfigsPayload | null | undefined,
    company: string | null | undefined,
    previous: string | null | undefined,
    values: Values,
    skip: (field: keyof QuotationFormData) => boolean = () => false,
): Values {
    const own = companyQuotationDefaults(settings, company);
    const before = companyQuotationDefaults(settings, previous);
    const formDefaults = builtInDropdownDefaults(configs, 'quotations', values as Record<string, unknown>);
    const changes: Values = {};
    for (const { field, key, description } of COMPANY_FIELDS) {
        if (skip(field)) continue;
        const current = values[field] ?? '';
        let next = own?.[key] ?? null;
        if (!next && before?.[key] && current === before[key]) next = typeof formDefaults[field] === 'string' ? (formDefaults[field] as string) : null;
        if (!next || next === current) continue;
        changes[field] = next;
        if (description) {
            const templateOf = (value: string) =>
                optionDescriptionTemplate(findCategory(configs, description.categoryKey)?.options.find((o) => o.value === value)?.meta, value, description.fallback);
            const text = values[description.field] ?? '';
            if (!text.trim() || text === templateOf(current)) changes[description.field] = templateOf(next);
        }
    }
    return changes;
}

/**
 * A new quotation's issuing company defaults (Admin › Quotation Settings, SAL-01): once the form is `ready`, the
 * starting company's Validation Period, Terms & Condition and Payment Terms replace the dropdown defaults (fields in
 * `keep` and fields the user already changed stay, and the form stays clean); when the user picks another Issuing
 * Company, its defaults are filled in.
 */
export function useIssuingCompanyDefaults(methods: UseFormReturn<QuotationFormData>, { enabled, ready, keep }: { enabled: boolean; ready: boolean; keep?: Values }) {
    const { data: settings } = useQuotationSettings({ enabled });
    const configs = useFormConfigs();
    const latest = useRef({ settings, configs, keep });
    useLayoutEffect(() => {
        latest.current = { settings, configs, keep };
    });
    const applied = useRef(false);
    const company = useRef<string | null>(null);

    // The starting company's defaults, once: they become the form's defaults, so an untouched form stays clean.
    useEffect(() => {
        if (!enabled || !ready || !settings || applied.current) return;
        applied.current = true;
        const defaults = { ...(methods.control._defaultValues as Values) };
        const values = methods.getValues();
        company.current = values.company ?? null;
        const kept = latest.current.keep ?? {};
        const changes = issuingCompanyChanges(settings, configs, values.company, null, values, (field) => kept[field] !== undefined || !same(values[field], defaults[field]));
        if (Object.keys(changes).length === 0) return;
        setStartingValues(methods, changes);
    }, [enabled, ready, settings, configs, methods]);

    // The user picks another Issuing Company: its defaults are filled in.
    useEffect(() => {
        if (!enabled) return;
        const subscription = methods.watch((values, { name, type }) => {
            const previous = company.current;
            company.current = values.company ?? null;
            if (name !== 'company' || type !== 'change' || previous === company.current || !latest.current.settings) return;
            const changes = issuingCompanyChanges(latest.current.settings, latest.current.configs, values.company, previous, values as Values);
            for (const [field, value] of Object.entries(changes)) {
                methods.setValue(field as keyof QuotationFormData, value as never, { shouldDirty: true, shouldValidate: true });
            }
        });
        return () => subscription.unsubscribe();
    }, [enabled, methods]);
}
