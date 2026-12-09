import { z } from 'zod';
import { CUSTOM_FIELD_TYPES } from '../form-configs/formConfig.defaults.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';

/**
 * The lead fields a web form can ask (SAL-05). Labels, options and hints come from the lead form's configuration
 * (Admin › Form Builder), so a field reads the same on the form and in the CRM:
 *
 * - Built-in lead fields visitors can fill: the contact person, organization, product category and billing address.
 *   State and Country are typed (the address masters keep what they know, the rest stays in the Description).
 * - `message`: a long text that goes into the lead's Description.
 * - Any active custom lead field, as `custom:<fieldKey>`.
 *
 * A field an admin archives or deletes later drops out of the form by itself.
 */

export const MESSAGE_KEY = 'message';
export const MESSAGE_LABEL = 'Message';
export const CUSTOM_PREFIX = 'custom:';
export const NAME_KEY = 'name';

/** Built-in lead fields a form may ask, with the input visitors get. */
const BUILT_IN_TYPES = {
    name: 'text',
    mobile: 'phone',
    otherPhone: 'phone',
    emailAddress: 'email',
    organizationName: 'text',
    designation: 'select',
    department: 'select',
    productCategory: 'multiselect',
    primaryAddress: 'textarea',
    primaryCity: 'text',
    primaryState: 'text',
    primaryPostalCode: 'pincode',
    primaryCountry: 'text',
} as const;

export type BuiltInKey = keyof typeof BUILT_IN_TYPES;
export const isBuiltInKey = (key: string): key is BuiltInKey => Object.hasOwn(BUILT_IN_TYPES, key);

export const MAX_FORM_FIELDS = 40;

export const fieldSpecSchema = z.object({
    key: z.string().trim().min(1).max(120),
    required: z.boolean().default(false),
});
export type WebFormFieldSpec = z.infer<typeof fieldSpecSchema>;

/** The fields as stored: Name first and required, each key once. */
export const fieldSpecsSchema = z
    .array(fieldSpecSchema)
    .max(MAX_FORM_FIELDS, { message: `A form can ask at most ${MAX_FORM_FIELDS} fields.` })
    .transform((specs) => {
        const seen = new Set<string>([NAME_KEY]);
        const rest = specs.filter((s) => !seen.has(s.key) && seen.add(s.key));
        return [{ key: NAME_KEY, required: true }, ...rest];
    });

export interface FieldOption {
    value: string;
    label: string;
}

/** A field a form can ask, as the editor lists it and the page renders it. */
export interface WebFormFieldDef {
    key: string;
    label: string;
    /** The input: a custom field type (text, textarea, phone, email, select, multiselect, checkbox, date, …). */
    type: string;
    custom: boolean;
    placeholder: string | null;
    hint: string | null;
    /** Select / multi-select: the active options. */
    options: FieldOption[] | null;
    /** The Form Builder definition (custom fields only: their format and rule checks). */
    definition: FormFieldDefinitionDto | null;
}

/** Every field a form can ask now, by key, in the lead form's order (Message last). */
export function fieldCatalog(configs: FormConfigsPayload): Map<string, WebFormFieldDef> {
    const options = new Map(configs.categories.map((c) => [c.id, c.options.filter((o) => o.isActive).map((o) => ({ value: o.value, label: o.label }))]));
    const catalog = new Map<string, WebFormFieldDef>();
    const leadFields = (configs.fieldsByModule.leads ?? []).filter((f) => !f.isDeleted && f.isActive);
    for (const field of leadFields) {
        const builtIn = field.isSystem && isBuiltInKey(field.fieldKey);
        // A "Record link" picks a CRM record, which a public visitor can't browse (CRM-395).
        const custom = !field.isSystem && field.fieldType !== 'recordlink' && (CUSTOM_FIELD_TYPES as readonly string[]).includes(field.fieldType);
        if (!builtIn && !custom) continue;
        const type = builtIn ? BUILT_IN_TYPES[field.fieldKey as BuiltInKey] : field.fieldType;
        const key = builtIn ? field.fieldKey : `${CUSTOM_PREFIX}${field.fieldKey}`;
        catalog.set(key, {
            key,
            label: field.label,
            type,
            custom,
            placeholder: field.placeholder,
            hint: field.hint,
            options: type === 'select' || type === 'multiselect' ? (field.dropdownCategoryId ? (options.get(field.dropdownCategoryId) ?? []) : []) : null,
            definition: custom ? field : null,
        });
    }
    catalog.set(MESSAGE_KEY, { key: MESSAGE_KEY, label: MESSAGE_LABEL, type: 'textarea', custom: false, placeholder: null, hint: null, options: null, definition: null });
    return catalog;
}

/** A form's fields that can still be asked (an archived or deleted field drops out), with their definitions. */
export function formFields(specs: readonly WebFormFieldSpec[], catalog: ReadonlyMap<string, WebFormFieldDef>): (WebFormFieldDef & { required: boolean })[] {
    return specs.flatMap((spec) => {
        const def = catalog.get(spec.key);
        return def ? [{ ...def, required: spec.key === NAME_KEY || spec.required }] : [];
    });
}

/** The stored field list (an unreadable one asks just the name). */
export function parseFieldSpecs(json: string): WebFormFieldSpec[] {
    try {
        const parsed = fieldSpecsSchema.safeParse(JSON.parse(json));
        if (parsed.success) return parsed.data;
    } catch {
        // Fall through.
    }
    return [{ key: NAME_KEY, required: true }];
}
