import type { ApiResponse } from '../types/api.types';
import type {
    CreateCategoryPayload,
    CreateFieldPayload,
    CreateOptionPayload,
    CreateSharedFieldPayload,
    CrmModuleKey,
    DropdownCategoryDto,
    DropdownOptionDto,
    FormConfigsPayload,
    FormFieldDefinitionDto,
    SharedFieldDto,
    UpdateCategoryPayload,
    UpdateFieldPayload,
    UpdateOptionPayload,
} from '../types/formConfig.types';
import { apiClient } from './apiClient';
import { notifyCrmUpdate } from './crmSync';
import { setFormConfigs } from './masterData.store';

const BASE = '/api/form-configs';
/** Sync entity name: QueryProvider refreshes the form-config queries when it sees it. */
export const FORM_CONFIG_SYNC_ENTITY = 'form-configs';

const enc = encodeURIComponent;

/** Every write broadcasts so open forms, drawers and other tabs pick up the new configuration right away. */
async function mutate<T>(request: Promise<ApiResponse<T>>): Promise<T> {
    const res = await request;
    notifyCrmUpdate(FORM_CONFIG_SYNC_ENTITY);
    return res.data;
}

export const formConfigService = {
    /**
     * The full configuration, archived options and fields included: forms offer only active ones, but archived
     * ones are still needed to label and display values that existing records hold.
     */
    async getAllConfigs(): Promise<FormConfigsPayload> {
        const res = await apiClient.get<ApiResponse<FormConfigsPayload>>(BASE, { params: { includeInactive: true } });
        setFormConfigs(res.data);
        return res.data;
    },

    // ── Dropdowns ──
    createCategory: (payload: CreateCategoryPayload) => mutate(apiClient.post<ApiResponse<DropdownCategoryDto>>(`${BASE}/categories`, payload)),
    updateCategory: (categoryKey: string, payload: UpdateCategoryPayload) =>
        mutate(apiClient.patch<ApiResponse<DropdownCategoryDto>>(`${BASE}/categories/${enc(categoryKey)}`, payload)),
    addOption: (categoryKey: string, payload: CreateOptionPayload) =>
        mutate(apiClient.post<ApiResponse<DropdownOptionDto>>(`${BASE}/categories/${enc(categoryKey)}/options`, payload)),
    updateOption: (optionId: string, payload: UpdateOptionPayload) =>
        mutate(apiClient.patch<ApiResponse<DropdownOptionDto>>(`${BASE}/options/${enc(optionId)}`, payload)),
    /** Permanent delete of an admin-created dropdown, its options and the custom fields linked to it. */
    deleteCategory: (categoryKey: string) => mutate(apiClient.delete<ApiResponse<{ key: string }>>(`${BASE}/categories/${enc(categoryKey)}`)),
    /** Permanent delete; rejected for system options. (Archive = updateOption({ isActive: false }).) */
    deleteOption: (optionId: string) => mutate(apiClient.delete<ApiResponse<{ id: string }>>(`${BASE}/options/${enc(optionId)}`)),
    reorderOptions: (categoryKey: string, optionIds: string[]) =>
        mutate(apiClient.put<ApiResponse<DropdownCategoryDto>>(`${BASE}/categories/${enc(categoryKey)}/options/reorder`, { optionIds })),

    // ── Fields ──
    createField: (payload: CreateFieldPayload) => mutate(apiClient.post<ApiResponse<FormFieldDefinitionDto>>(`${BASE}/fields`, payload)),
    updateField: (fieldId: string, payload: UpdateFieldPayload) =>
        mutate(apiClient.patch<ApiResponse<FormFieldDefinitionDto>>(`${BASE}/fields/${enc(fieldId)}`, payload)),
    /** Permanent delete: a custom field's row is removed, a built-in field becomes a hidden tombstone. */
    deleteField:(fieldId: string) => mutate(apiClient.delete<ApiResponse<{ id: string }>>(`${BASE}/fields/${enc(fieldId)}`)),
    // ── Shared fields (CRM-471) ──
    createSharedField: (payload: CreateSharedFieldPayload) => mutate(apiClient.post<ApiResponse<SharedFieldDto>>(`${BASE}/shared-fields`, payload)),
    /** The field and every same-key custom field of other forms become one shared field with this field's settings. */
    /** `fieldIds`: the other forms' copies to join (all fitting ones when left out). */
    makeFieldShared: (fieldId: string, fieldIds?: string[]) =>
        mutate(
            apiClient.post<ApiResponse<{ sharedField: SharedFieldDto; linked: number; leftOut: { module: string; label: string }[] }>>(
                `${BASE}/fields/${enc(fieldId)}/make-shared`,
                fieldIds ? { fieldIds } : {},
            ),
        ),
    /** Ends a shared field (CRM-536): `keepFieldId` keeps it; the other forms keep theirs or lose them. */
    unshareField: (sharedFieldId: string, payload: { keepFieldId: string; others: 'keep' | 'remove' }) =>
        mutate(apiClient.post<ApiResponse<{ id: string }>>(`${BASE}/shared-fields/${enc(sharedFieldId)}/unshare`, payload)),
    /** Unshares it from these forms' copies only (CRM-549): they keep the field as their own; the rest stay shared. */
    detachSharedField: (sharedFieldId: string, fieldIds: string[]) =>
        mutate(apiClient.post<ApiResponse<{ id: string; ended: boolean }>>(`${BASE}/shared-fields/${enc(sharedFieldId)}/detach`, { fieldIds })),
    /** Deletes the shared field and takes it off every form (records keep their values). */
    deleteSharedField: (sharedFieldId: string) => mutate(apiClient.delete<ApiResponse<{ id: string }>>(`${BASE}/shared-fields/${enc(sharedFieldId)}`)),
    reorderFields: (module: CrmModuleKey, fieldIds: string[]) =>
        mutate(apiClient.put<ApiResponse<FormFieldDefinitionDto[]>>(`${BASE}/modules/${enc(module)}/fields/reorder`, { fieldIds })),
    /** Convert Lead's own order of a contact / organization / opportunity's fields; [] → the record's form order again. */
    reorderConvertFields: (module: CrmModuleKey, fieldIds: string[]) =>
        mutate(apiClient.put<ApiResponse<FormFieldDefinitionDto[]>>(`${BASE}/modules/${enc(module)}/fields/convert-order`, { fieldIds })),
    renameSection: (module: CrmModuleKey, sectionKey: string, sectionLabel: string) =>
        mutate(apiClient.patch<ApiResponse<FormFieldDefinitionDto[]>>(`${BASE}/modules/${enc(module)}/sections/${enc(sectionKey)}`, { sectionLabel })),
    /** A module setting, e.g. ('leads', 'ratingNewLead', { hot, warm }): the new-lead Rating limits. */
    setModuleSetting: (module: CrmModuleKey, key: string, value: unknown) =>
        mutate(apiClient.put<ApiResponse<unknown>>(`${BASE}/modules/${enc(module)}/settings/${enc(key)}`, { value })),
};
