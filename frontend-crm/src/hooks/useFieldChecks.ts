import { useMemo } from 'react';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { activeFieldChecks, checkInputHints, checksHint, TALLY_SERIAL_FIELD, type FieldCheck } from '@/lib/field-checks/fieldChecks';
import type { CrmModuleKey } from '@/types/formConfig.types';
import { moduleFields } from '@/utils/formConfig';

export interface FieldChecksInfo {
    /** The field's checks that run (Form Builder › Validations, CRM-449); its defaults until the configuration loads. */
    checks: FieldCheck[];
    /** Typing stops here (the shortest maximum or exact length). */
    maxLength?: number;
    /** A digits-only check: numeric keyboard, other characters dropped. */
    digitsOnly: boolean;
    /** "9 digits, starts with 7": for the input's hint. */
    hint?: string;
}

/** A built-in field's checks, input limits and hint, from the admin's Form Builder settings. */
export function useFieldChecks(module: CrmModuleKey, fieldKey: string, fieldType = 'text'): FieldChecksInfo {
    const configs = useFormConfigs();
    return useMemo(() => {
        const field = moduleFields(configs, module).find((f) => f.isSystem && f.fieldKey === fieldKey);
        const checks = activeFieldChecks(field ?? { fieldKey, fieldType, isSystem: true });
        return { checks, ...checkInputHints(checks), hint: checksHint(checks) };
    }, [configs, module, fieldKey, fieldType]);
}

/** The Tally Serial No checks, which opportunity product lines use too (they have no Form Builder field of their own). */
export const useTallySerialChecks = (): FieldChecksInfo => useFieldChecks(TALLY_SERIAL_FIELD.module, TALLY_SERIAL_FIELD.fieldKey);
