'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get, useFormContext, type FieldValues, type UseFormReturn } from 'react-hook-form';
import { NO_FIELD_RULE_EFFECTS, fieldRuleEffects, fieldRuleFills, type FieldRuleEffects } from '@/lib/conditions/fieldRules';
import { useBusinessToday } from '@/utils/userAvailability';
import { fieldRuleContext, formFieldRules, isRuleClearedValue, limitOptions, ruleClearValue, ruleFillValue, sameRuleEffects } from '@/utils/fieldRules';
import { useFormConfigs, resolveConfiguredFieldProps, type ConfiguredFieldDefaults, type ConfiguredFieldProps } from '@/hooks/queries/useFormConfigs';
import { sectionKeyFromLabel, type CrmModuleKey, type FormConfigsPayload, type FormFieldDefinitionDto } from '@/types/formConfig.types';
import { allModuleFieldsIncludingDeleted, fieldFormName, findCategory, moduleFields, parseDefaultValue } from '@/utils/formConfig';
import { convertOrderedFields, convertSettingsOf } from '@/utils/convertLeadFields';
import type { ConvertModule } from '@/validations/convertLead.schema';
import { useCodedDefaultsRecorder } from './CodedFieldDefaultsContext';

/**
 * Applies admin form customizations to the hand-built module forms without rewriting them: a form wraps its
 * fields in `<FormConfigProvider module="leads">`, and the shared primitives (FormField, StyledSelect,
 * RhfChipGroup, RhfTextField, SectionLabel) look up the built-in field matching their `name` and apply its
 * label / required / hint / placeholder / size / visibility / dropdown options. Outside a provider (or for
 * names with no definition) everything renders exactly as coded.
 */

interface FormConfigContextValue {
    module: CrmModuleKey;
    configs: FormConfigsPayload | null;
    /** Built-in field definitions by RHF name. */
    systemFields: Map<string, FormFieldDefinitionDto>;
    /** Current section label by section key (built-in sections). */
    sectionLabels: Map<string, string>;
    /**
     * Built-in sections an admin deleted or emptied: at least one of the built-in fields the form places there was
     * deleted or moved to another section, the rest are deleted, hidden or moved, and no visible field (built-in or
     * custom) is left in the section. Their hand-built heading and grids render nothing.
     */
    deletedSectionKeys: Set<string>;
    /** Custom fields of the module (archived included), in admin order. */
    customFields: FormFieldDefinitionDto[];
    /** Grids showing each section (`tabKey::sectionKey`), in mount order: the first one also shows its custom fields. */
    sectionClaims: Record<string, string[]>;
    /** Registers a grid as showing a section; returns the release function. */
    claimSection: (sectionId: string, gridId: string) => () => void;
    /** Elements of built-in fields an admin moved to another section, handed from their home grid to the new one. */
    movedFields: MovedFieldStore;
    /**
     * What the form's field rules (Form Builder › Field Rules, CRM-407) do for the values on the form right now:
     * fields hidden, required, and dropdowns limited, by field key. Followed as the user types.
     */
    ruleEffects: FieldRuleEffects;
}

/** `tabKey::sectionKey` of a field's section. */
export const sectionIdOf = (field: Pick<FormFieldDefinitionDto, 'tabKey' | 'sectionKey'>) => `${field.tabKey}::${field.sectionKey}`;

/** Section the hand-built form renders a field in: a built-in field's default tab + section, else its configured ones. */
export const homeSectionIdOf = (field: Pick<FormFieldDefinitionDto, 'tabKey' | 'sectionKey' | 'defaultSectionKey' | 'defaultTabKey'>) =>
    `${field.defaultTabKey ?? field.tabKey}::${field.defaultSectionKey ?? field.sectionKey}`;

/** Claim id of a DynamicModuleCustomFields block: it renders a tab's sections that no grid shows. */
export const dynamicHostIdOf = (tabKey: string) => `dyn::${tabKey}`;

/** A built-in field the admin moved to another tab than the one the form's JSX places it on. */
export const isMovedAcrossTabs = (field: FormFieldDefinitionDto) =>
    field.isSystem && Boolean(field.defaultTabKey) && field.defaultTabKey !== field.tabKey;

/** A built-in field the admin dragged out of the section (or tab) the form's JSX places it in. */
export const isMovedBuiltIn = (field: FormFieldDefinitionDto) =>
    field.isSystem &&
    !field.isDeleted &&
    ((Boolean(field.defaultSectionKey) && field.defaultSectionKey !== field.sectionKey) || isMovedAcrossTabs(field));

/** Whether something on the mounted form can show a field's (new) section: its grid, or the tab's custom-field block. */
export const hasHostFor = (claims: Record<string, string[]>, field: FormFieldDefinitionDto) =>
    Boolean(claims[sectionIdOf(field)]?.length || claims[dynamicHostIdOf(field.tabKey)]?.length);

/**
 * Hand-off of moved built-in fields between grids. The grid whose JSX holds the field publishes the element (each
 * render, after commit); the grid (or custom-field block) showing the field's new section renders it there. It is
 * a tiny external store so publishing never re-renders the form itself, only the receivers (and only on change).
 */
export interface MovedFieldStore {
    publish(fieldKey: string, node: React.ReactNode): void;
    unpublish(fieldKey: string, node: React.ReactNode): void;
    get(fieldKey: string): React.ReactNode | undefined;
    subscribe(listener: () => void): () => void;
    getVersion(): number;
}

function createMovedFieldStore(): MovedFieldStore {
    const nodes = new Map<string, React.ReactNode>();
    const listeners = new Set<() => void>();
    let version = 0;
    const emit = () => {
        version++;
        listeners.forEach((l) => l());
    };
    return {
        publish(fieldKey, node) {
            if (nodes.get(fieldKey) === node) return;
            nodes.set(fieldKey, node);
            emit();
        },
        unpublish(fieldKey, node) {
            if (nodes.get(fieldKey) !== node) return;
            nodes.delete(fieldKey);
            emit();
        },
        get: (fieldKey) => nodes.get(fieldKey),
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getVersion: () => version,
    };
}

/** A field that shows nothing on the form (deleted, archived or hidden). */
export const isHiddenField = (field: FormFieldDefinitionDto) => Boolean(field.isDeleted) || !field.isActive || !field.isVisibleInForm;

/** See FormConfigContextValue.deletedSectionKeys. */
function deletedSections(systemFields: FormFieldDefinitionDto[], live: FormFieldDefinitionDto[]): Set<string> {
    const shown = new Set(live.filter((f) => !isHiddenField(f)).map((f) => f.sectionKey));
    const byHome = new Map<string, FormFieldDefinitionDto[]>();
    for (const field of systemFields) {
        const home = field.defaultSectionKey ?? field.sectionKey;
        byHome.set(home, [...(byHome.get(home) ?? []), field]);
    }
    const deleted = new Set<string>();
    for (const [sectionKey, fields] of byHome) {
        if (shown.has(sectionKey)) continue;
        // Every built-in field left (deleted, hidden) or was moved to another section: no empty card stays behind.
        const movedOut = (f: FormFieldDefinitionDto) => !isHiddenField(f) && isMovedBuiltIn(f);
        if (fields.some((f) => f.isDeleted || movedOut(f)) && fields.every((f) => isHiddenField(f) || movedOut(f))) deleted.add(sectionKey);
    }
    return deleted;
}

const FormConfigContext = createContext<FormConfigContextValue | null>(null);

export interface FormConfigProviderProps {
    module: CrmModuleKey;
    /**
     * For a form that collects another module's built-in fields under its own names (Convert Lead builds a contact,
     * an organization and an opportunity): module `fieldKey` → this form's field name. Fields not listed keep their key.
     */
    fieldNames?: Readonly<Record<string, string>>;
    /**
     * The form only borrows the module's built-in fields (Convert Lead): labels, required, hidden, placeholders,
     * widths, dropdown options and order apply, but the module's own tabs, sections and custom fields don't. Custom
     * fields aren't collected there, sections the admin moved fields between don't exist, and one grid shows every
     * field however the module's form splits them.
     */
    borrowed?: boolean;
    children: React.ReactNode;
}

/**
 * Follows the form's field rules while it is filled in (inside a React Hook Form; none outside one): the effects for the
 * current values, the values rules fill in when they start to hold because a field changed (never when a record
 * loads), the values clearing rules empty when they hide a field because a field changed, and the locked values put
 * back when their rule stops holding because a field changed (CRM-564: back to what the field held before the rule
 * filled it in, else its default, e.g. Add Document No once Sales Stage leaves PO). Locked values are put
 * in by the field itself (useRuleLockedValue), which knows whether the form is being edited. `fieldNames` maps a
 * module field key to the form's name for it (Convert Lead).
 */
function useFieldRuleEffects(configs: FormConfigsPayload | null, module: CrmModuleKey, fieldNames?: Readonly<Record<string, string>>): FieldRuleEffects {
    // Null outside a React Hook Form (the type doesn't say so).
    const form = useFormContext() as UseFormReturn<FieldValues> | null;
    const ruled = useMemo(() => formFieldRules(configs, module), [configs, module]);
    const today = useBusinessToday();
    const reader = useMemo(() => {
        if (!ruled) return null;
        const fields = new Map((configs ? moduleFields(configs, module) : []).map((f) => [f.fieldKey, f]));
        const nameOf = (key: string) => {
            const field = fields.get(key);
            return fieldNames?.[key] ?? (field ? fieldFormName(field) : key);
        };
        const keys = new Set([...ruled.conditionFields.map((f) => f.key), ...ruled.targets.map((t) => t.key)]);
        // The record as the rules read it: the form's values, by module field key when the form names them otherwise.
        const recordOf = (values: FieldValues) => (fieldNames ? Object.fromEntries([...keys].map((key) => [key, get(values, nameOf(key))])) : values);
        const evaluate = (values: FieldValues) => fieldRuleEffects(ruled.rules, recordOf(values), ruled.conditionFields, fieldRuleContext(today));
        // A field's starting value (its default, else empty in the shape `held` has).
        const startOf = (key: string, held: unknown) => {
            const field = fields.get(key);
            const category = configs && field?.dropdownCategoryKey ? findCategory(configs, field.dropdownCategoryKey) : undefined;
            return (field ? parseDefaultValue(field, category) : undefined) ?? ruleClearValue(held);
        };
        return { fields, nameOf, evaluate, startOf };
    }, [ruled, configs, module, fieldNames, today]);
    // The values on the form when the rules (or the form) came: what shows until the user changes something.
    const initial = useMemo(() => (form && reader ? reader.evaluate(form.getValues()) : NO_FIELD_RULE_EFFECTS), [form, reader]);
    const [watched, setWatched] = useState<{ reader: unknown; effects: FieldRuleEffects } | null>(null);
    useEffect(() => {
        if (!form || !reader || !ruled) return;
        let current = reader.evaluate(form.getValues());
        // What a field held before a locked fill-in replaced it, by form name: put back when the rule stops holding.
        const beforeLock = new Map<string, unknown>();
        const subscription = form.watch((values, info) => {
            const next = reader.evaluate(values as FieldValues);
            const previous = current;
            current = next;
            setWatched((shown) => (shown?.reader === reader && sameRuleEffects(shown.effects, next) ? shown : { reader, effects: next }));
            // Only a user change (not a reset loading a record) fills in and clears values.
            if (!info.name) return;
            // Fields a clearing rule just hid are emptied (with the record they link to).
            for (const key of next.cleared) {
                if (previous.cleared.has(key)) continue;
                const field = reader.fields.get(key);
                for (const name of [reader.nameOf(key), field?.recordLink?.idKey]) {
                    if (!name) continue;
                    const current: unknown = form.getValues(name);
                    if (isRuleClearedValue(current)) continue;
                    form.setValue(name, ruleClearValue(current), { shouldDirty: true });
                    form.clearErrors(name);
                }
            }
            // A locked value whose rule stopped holding goes back, unless another rule still locks the field.
            const ended = new Set([...previous.matched].filter((id) => !next.matched.has(id)));
            for (const fill of fieldRuleFills(ruled.rules, ended)) {
                if (!fill.lock || next.locked.has(fill.field)) continue;
                const name = reader.nameOf(fill.field);
                const held: unknown = form.getValues(name);
                const had = beforeLock.has(name);
                const before = beforeLock.get(name);
                beforeLock.delete(name);
                if (JSON.stringify(held) !== JSON.stringify(ruleFillValue(reader.fields.get(fill.field), fill.value))) continue;
                const value = had ? before : reader.startOf(fill.field, held);
                if (JSON.stringify(held) === JSON.stringify(value)) continue;
                form.setValue(name, value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
            }
            const started = new Set([...next.matched].filter((id) => !previous.matched.has(id)));
            if (started.size === 0) return;
            for (const fill of fieldRuleFills(ruled.rules, started)) {
                if (next.hidden.has(fill.field)) continue;
                const value = ruleFillValue(reader.fields.get(fill.field), fill.value);
                const name = reader.nameOf(fill.field);
                if (fill.lock && !beforeLock.has(name)) beforeLock.set(name, form.getValues(name));
                if (JSON.stringify(form.getValues(name)) === JSON.stringify(value)) continue;
                form.setValue(name, value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
            }
        });
        return () => subscription.unsubscribe();
    }, [form, reader, ruled]);
    return watched?.reader === reader ? watched.effects : initial;
}

export function FormConfigProvider({ module, fieldNames, borrowed = false, children }: FormConfigProviderProps) {
    const configs = useFormConfigs();
    const ruleEffects = useFieldRuleEffects(configs, module, fieldNames);
    const [movedFields] = useState(createMovedFieldStore);
    const [sectionClaims, setSectionClaims] = useState<Record<string, string[]>>({});
    const claimSection = useCallback((sectionId: string, gridId: string) => {
        setSectionClaims((c) => (c[sectionId]?.includes(gridId) ? c : { ...c, [sectionId]: [...(c[sectionId] ?? []), gridId] }));
        return () => setSectionClaims((c) => ({ ...c, [sectionId]: (c[sectionId] ?? []).filter((id) => id !== gridId) }));
    }, []);
    const value = useMemo<FormConfigContextValue>(() => {
        const live = moduleFields(configs, module);
        // Convert Lead's own order and sections (Form Builder › Convert Lead), so its grids sort by them rather than
        // by the module form's order.
        const convertPlaced = borrowed
            ? new Map(convertOrderedFields(configs, module as ConvertModule).map((f) => [f.id, f]))
            : undefined;
        // Deleted built-in fields stay in systemFields so their hand-built inputs resolve to hidden (useFieldOverride).
        const systemFields = allModuleFieldsIncludingDeleted(configs, module)
            .filter((f) => f.isSystem)
            // A borrowing form has no sections to move fields between: every field counts as sitting where it is.
            // Convert Lead (the borrowing form) shows the fields an admin put on it, whatever the module's form shows.
            // It also takes Convert Lead's own width, "required" and position where an admin set them.
            .map((f) =>
                borrowed
                    ? { ...(convertPlaced?.get(f.id) ?? convertSettingsOf(f)), defaultSectionKey: null, defaultTabKey: null, isVisibleInForm: f.isVisibleInConvert }
                    : f,
            );
        return {
            module,
            configs,
            systemFields: new Map(systemFields.map((f) => [fieldNames?.[f.fieldKey] ?? f.fieldKey, f])),
            sectionLabels: new Map(live.filter((f) => f.isSystem).map((f) => [f.sectionKey, f.sectionLabel])),
            deletedSectionKeys: borrowed ? new Set<string>() : deletedSections(systemFields, live),
            customFields: borrowed ? [] : live.filter((f) => !f.isSystem),
            sectionClaims,
            claimSection,
            movedFields,
            ruleEffects,
        };
    }, [configs, module, fieldNames, borrowed, sectionClaims, claimSection, movedFields, ruleEffects]);
    return <FormConfigContext.Provider value={value}>{children}</FormConfigContext.Provider>;
}

/**
 * Renders its children as if outside any FormConfigProvider: a part of another record placed inside a module's form (a
 * sub-opportunity's own Billing Details section on its parent's view-only BASIC tab) takes none of that module's Form Builder
 * settings or Field Rules.
 */
export function WithoutFormConfig({ children }: { children: React.ReactNode }) {
    return <FormConfigContext.Provider value={null}>{children}</FormConfigContext.Provider>;
}

/** The whole form configuration context (null outside a FormConfigProvider). */
export function useFormConfigContext(): FormConfigContextValue | null {
    return useContext(FormConfigContext);
}

/** The module whose configuration applies here, if any. */
export function useFormConfigModule(): CrmModuleKey | undefined {
    return useContext(FormConfigContext)?.module;
}

/**
 * Admin overrides for the built-in field bound to `name` (undefined outside a provider or with no definition,
 * so callers keep their own props).
 */
export function useFieldOverride(name: string | undefined, defaults: ConfiguredFieldDefaults): ConfiguredFieldProps | undefined {
    const ctx = useContext(FormConfigContext);
    const recorder = useCodedDefaultsRecorder();
    if (recorder) {
        // Form builder harvest: report the coded texts and render the form exactly as coded.
        if (name) {
            recorder.record(name, {
                placeholder: defaults.placeholder || undefined,
                hint: typeof defaults.hint === 'string' && defaults.hint ? defaults.hint : undefined,
            });
        }
        return undefined;
    }
    if (!ctx || !name) return undefined;
    const field = ctx.systemFields.get(name);
    if (!field) return undefined;
    return withRuleEffects(resolveConfiguredFieldProps(ctx.configs, field, defaults), field, ctx.ruleEffects);
}

/** A field's configured props with the form's field rules applied: hidden, required, locked and its dropdown's options. */
function withRuleEffects(props: ConfiguredFieldProps, field: FormFieldDefinitionDto, effects: FieldRuleEffects): ConfiguredFieldProps {
    const { fieldKey } = field;
    const hidden = props.hidden || effects.hidden.has(fieldKey);
    const allowed = effects.allowedOptions.get(fieldKey);
    const locked = effects.locked.get(fieldKey);
    if (hidden === props.hidden && !effects.required.has(fieldKey) && !allowed && locked === undefined) return props;
    return {
        ...props,
        hidden,
        required: !hidden && (Boolean(props.required) || effects.required.has(fieldKey)),
        options: limitOptions(props.options, allowed),
        lockedValue: locked === undefined ? undefined : ruleFillValue(field, locked),
    };
}

/**
 * What the form's field rules do to the field `fieldKey` (custom fields, which have no built-in override): hidden,
 * required, the options its dropdown may offer (undefined: no limit) and the value a rule locks it at (undefined:
 * not locked). Nothing outside a FormConfigProvider.
 */
export function useFieldRuleState(fieldKey: string): { hidden: boolean; required: boolean; allowedOptions?: readonly string[]; lockedValue?: unknown } {
    const ctx = useContext(FormConfigContext);
    const effects = ctx?.ruleEffects ?? NO_FIELD_RULE_EFFECTS;
    const locked = effects.locked.get(fieldKey);
    const field = locked === undefined ? undefined : ctx?.customFields.find((f) => f.fieldKey === fieldKey);
    return {
        hidden: effects.hidden.has(fieldKey),
        required: effects.required.has(fieldKey),
        allowedOptions: effects.allowedOptions.get(fieldKey),
        lockedValue: locked === undefined ? undefined : ruleFillValue(field, locked),
    };
}

/**
 * Puts a field rule's locked value in the field bound to `name` while the form is being filled in (create / edit, not
 * view): when the rule starts to hold, and when a record opens with another value (the server would refuse it).
 */
export function useRuleLockedValue(name: string | undefined, lockedValue: unknown, editing: boolean): void {
    // Null outside a React Hook Form (the type doesn't say so).
    const form = useFormContext() as UseFormReturn<FieldValues> | null;
    const target = lockedValue === undefined ? undefined : JSON.stringify(lockedValue);
    // Checked after every render: the field re-renders when its value changes (a reset loading a record included).
    useEffect(() => {
        if (!form || !name || !editing || target === undefined) return;
        if (JSON.stringify(form.getValues(name) ?? null) === target) return;
        form.setValue(name, JSON.parse(target), { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
    });
}

/**
 * The placeholder to show for the built-in field bound to `name`: the admin's override, else the coded one.
 * For controls whose placeholder isn't otherwise run through {@link useFieldOverride} (phone, lookup, address…).
 */
export function useConfiguredPlaceholder(name: string | undefined, coded: string | undefined): string | undefined {
    const override = useFieldOverride(name, { label: '', placeholder: coded });
    return override ? override.placeholder : coded;
}

/** Admin-renamed label of a built-in section, matched by the slug of the label the form hard-codes. */
export function useSectionLabelOverride(label: string): string {
    const ctx = useContext(FormConfigContext);
    return ctx?.sectionLabels.get(sectionKeyFromLabel(label)) ?? label;
}

/** Whether an admin deleted the built-in section the form hard-codes as `label` (false outside a provider). */
export function useIsSectionDeleted(label: string): boolean {
    const ctx = useContext(FormConfigContext);
    return Boolean(ctx?.deletedSectionKeys.has(sectionKeyFromLabel(label)));
}

// ── Current field name (lets StyledSelect find its field without a `name` prop) ──

const FieldNameContext = createContext<string | undefined>(undefined);

export function FieldNameProvider({ name, children }: { name?: string; children: React.ReactNode }) {
    return <FieldNameContext.Provider value={name}>{children}</FieldNameContext.Provider>;
}

export function useCurrentFieldName(): string | undefined {
    return useContext(FieldNameContext);
}
