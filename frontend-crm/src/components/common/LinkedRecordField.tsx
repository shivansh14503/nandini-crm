'use client';

import { useMemo } from 'react';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import type { CrmModuleKey, FormFieldDefinitionDto } from '@/types/formConfig.types';
import { recordLinkValueOf } from '@/utils/formConfig';

type AnyRecord = Record<string, unknown>;

/**
 * The page of the record a linked field points to (Jira CRM-380), from the field's `recordLink` and the record's
 * values: undefined when the field links to nothing or the record holds no linked id (a name typed without picking).
 */
export function linkedRecordHref(
    field: Pick<FormFieldDefinitionDto, 'recordLink' | 'fieldKey'> | undefined,
    record: object | null | undefined
): string | undefined {
    const link = field?.recordLink;
    if (!link || !record) return undefined;
    const values = record as AnyRecord;
    // A custom "Record link" field (CRM-395) holds `{ id, label }` under `customFields` (or under its own key).
    const ownValue = link.inValue ? ((values.customFields as AnyRecord | undefined)?.[field.fieldKey] ?? values[field.fieldKey]) : undefined;
    const id = link.inValue ? recordLinkValueOf(ownValue)?.id : values[link.idKey];
    const target = link.module ?? (link.moduleKey ? values[link.moduleKey] : undefined);
    if (typeof id !== 'string' || !id.trim() || typeof target !== 'string' || !target) return undefined;
    return recordHref(target, id) ?? undefined;
}

export interface RecordLinkFieldSetting {
    /** The admin turned on "Open linked record in new tab" for this field. */
    opensInNewTab: boolean;
    /** The linked record's page for this record, or undefined. */
    hrefFor: (record: object | null | undefined) => string | undefined;
}

/**
 * The Form Builder's "Open linked record in new tab" switch of a module's field (CRM-380), for every place that shows
 * the field's value: list cells, drawer blocks and the record page.
 */
export function useRecordLinkField(module: CrmModuleKey | undefined, fieldKey: string | undefined): RecordLinkFieldSetting {
    const configs = useFormConfigs();
    return useMemo(() => {
        const field = module && fieldKey ? configs?.fieldsByModule[module]?.find((f) => f.fieldKey === fieldKey) : undefined;
        return {
            opensInNewTab: Boolean(field?.recordLink && field.opensRecordInNewTab && field.isActive),
            hrefFor: (record) => linkedRecordHref(field, record),
        };
    }, [configs, module, fieldKey]);
}

/**
 * The fields of a module whose "Open linked record in new tab" switch is on (CRM-380), for list columns: pass
 * `newTab={fields.has('organizationName')}` to the cell's RecordLink.
 */
export function useNewTabLinkFields(module: CrmModuleKey): ReadonlySet<string> {
    const configs = useFormConfigs();
    return useMemo(
        () => new Set((configs?.fieldsByModule[module] ?? []).filter((f) => f.recordLink && f.opensRecordInNewTab && f.isActive).map((f) => f.fieldKey)),
        [configs, module],
    );
}
