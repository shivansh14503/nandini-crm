import { useMemo } from 'react';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import type { FormConfigsPayload } from '@/types/formConfig.types';

/**
 * Contract Renewal Rules (CRM-463): how many days before the Contract End Date the Renewal Reminder falls. An admin
 * sets it in Form Builder › Contracts › Renewal Rules (module setting `contracts.renewalReminder`, `{ daysBefore }`);
 * the API works the reminder out from it on every save. Mirrors backend contracts/contract.renewal.ts.
 */
export const CONTRACT_RENEWAL_SETTING = 'renewalReminder';
export const DEFAULT_RENEWAL_DAYS_BEFORE = 15;
export const MAX_RENEWAL_DAYS_BEFORE = 365;

/** The days a setting value gives; the default for none or an unreadable one. */
export function renewalDaysBeforeFrom(value: unknown): number {
    const days = (value as { daysBefore?: unknown } | null | undefined)?.daysBefore;
    return typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= MAX_RENEWAL_DAYS_BEFORE ? days : DEFAULT_RENEWAL_DAYS_BEFORE;
}

/** The days-before setting in a configuration payload (the saved one, or the Form Builder's draft). */
export const renewalDaysBeforeOf = (configs: FormConfigsPayload | null | undefined): number =>
    renewalDaysBeforeFrom(configs?.moduleSettings?.contracts?.[CONTRACT_RENEWAL_SETTING]);

/** The saved days-before setting (15 until the configuration has loaded). */
export function useRenewalDaysBefore(): number {
    const configs = useFormConfigs();
    return useMemo(() => renewalDaysBeforeOf(configs), [configs]);
}
