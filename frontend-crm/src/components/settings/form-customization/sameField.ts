/** When two fields with the same key on two forms are the same field (CRM-546, docs/system-design.md §8.52). */
import { CRM_MODULE_KEYS, recordLinkTargetOf, type FormConfigsPayload, type FormFieldDefinitionDto } from '@/types/formConfig.types';
import { storedModuleFieldRules } from '@/utils/fieldRules';
import { activeFieldChecks } from '@/lib/field-checks/fieldChecks';

/**
 * Why two fields with the same key on two forms are NOT the same field, as short phrases ("different options"); empty
 * when they truly are (docs/system-design.md §8.52, "Same field"). Same name alone isn't enough: they must also be the
 * same kind (both built-in or both custom), the same type of input, take their options from the same dropdown list,
 * link to the same module, have the same default value, the same switched-on validations and the same Field Rules
 * acting on them. Label, placeholder, hint, place, width, Required and visibility may differ (Make Shared lines up
 * the texts; the rest is always each form's own).
 */
export function fieldDifferences(configs: FormConfigsPayload, a: FormFieldDefinitionDto, b: FormFieldDefinitionDto): string[] {
    const reasons: string[] = [];
    if (a.fieldKey.toLowerCase() !== b.fieldKey.toLowerCase()) return ['a different field'];
    if (OWN_FIELD_PER_FORM.has(a.fieldKey.toLowerCase())) return ["each form's own field"];
    if (a.isSystem !== b.isSystem) reasons.push('one is built-in, the other custom');
    if (a.fieldType !== b.fieldType) reasons.push('a different type of input');
    if ((a.dropdownCategoryKey ?? '') !== (b.dropdownCategoryKey ?? '')) reasons.push('different options');
    if (linkTarget(a) !== linkTarget(b)) reasons.push('links to a different module');
    if ((a.defaultValue ?? '').trim() !== (b.defaultValue ?? '').trim()) reasons.push('a different default value');
    if (!sameList(checksOf(a), checksOf(b))) reasons.push('different validations');
    if (!sameList(rulesOn(configs, a), rulesOn(configs, b))) reasons.push('different field rules');
    return reasons;
}

/**
 * Keys that are never the same field on two forms, however alike they are (owner's call, CRM-558): each form's
 * Description describes its own kind of record (a product, a contract…), so no "Also on" and no Make Shared joining.
 */
const OWN_FIELD_PER_FORM: ReadonlySet<string> = new Set(['description']);

/** Whether two fields on two forms are the same field (see `fieldDifferences`). */
export const isSameField = (configs: FormConfigsPayload, a: FormFieldDefinitionDto, b: FormFieldDefinitionDto): boolean =>
    a.module !== b.module && fieldDifferences(configs, a, b).length === 0;

/**
 * The same field on the other forms (see `fieldDifferences`), for a field that isn't shared: in navbar order, active
 * fields only. Shared copies count only with `includeShared` (a form unshared from a shared field still has the same
 * field as its forms, CRM-549); a shared field's own copies are its shared placements instead (`fieldPlaces`).
 */
export function sameFieldElsewhere(configs: FormConfigsPayload, field: FormFieldDefinitionDto, { includeShared = false } = {}): FormFieldDefinitionDto[] {
    return CRM_MODULE_KEYS.flatMap((m) => configs.fieldsByModule[m] ?? []).filter(
        (other) => other.isActive && !other.isDeleted && (includeShared || !other.sharedFieldId) && isSameField(configs, field, other),
    );
}

const linkTarget = (f: FormFieldDefinitionDto): string => recordLinkTargetOf(f)?.module ?? f.recordLink?.module ?? f.recordLink?.moduleKey ?? '';

/** Order-free comparison of two lists of normalized items. */
function sameList(a: string[], b: string[]): boolean {
    const x = [...a].sort();
    const y = [...b].sort();
    return x.length === y.length && x.every((item, i) => item === y[i]);
}

/** JSON with sorted object keys, so the same settings written in another order compare equal. */
function stable(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
    if (value && typeof value === 'object') {
        const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null && v !== '');
        return `{${entries
            .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
            .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
            .join(',')}}`;
    }
    return JSON.stringify(value);
}

/** The field's switched-on validations, without their ids. */
const checksOf = (f: FormFieldDefinitionDto): string[] => activeFieldChecks(f).map((check) => stable({ ...check, id: undefined, enabled: undefined }));

/**
 * The enabled Field Rules of the field's form that act on it (show, hide, require, fill in, limit options, check):
 * each as its conditions plus the actions on this field. Rules where the field is only a condition act on other
 * fields, so they belong to those fields.
 */
function rulesOn(configs: FormConfigsPayload, f: FormFieldDefinitionDto): string[] {
    const key = f.fieldKey.toLowerCase();
    return storedModuleFieldRules(configs, f.module)
        .filter((rule) => rule.enabled)
        .flatMap((rule) => {
            const actions = rule.actions.filter((a) => a.fields.some((k) => k.toLowerCase() === key));
            return actions.length ? [stable({ when: rule.when, actions: actions.map((action) => ({ ...action, fields: undefined })) })] : [];
        });
}
