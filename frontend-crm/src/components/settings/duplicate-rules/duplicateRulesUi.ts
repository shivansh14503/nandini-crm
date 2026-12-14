import { useMemo } from 'react';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import {
    ALLOWED_TARGET_MODULES,
    allowedTargetFields,
    buildRuleFieldCatalog,
    type ModuleFieldCatalog,
    type RuleFieldCatalog,
    type UnavailableField,
} from '@/lib/duplicates/catalog';
import { DUP_MODULES, type DupAction, type DuplicateRule, type DuplicateTarget, type DupModule, type MatchMethod } from '@/lib/duplicates/rules';

/** Admin › Data › Duplicate Rules (DAT-01): shared styles and helpers of the rule cards, editor and test panel. */

export const DUPLICATE_RULES_SETTING_KEY = 'data.duplicateRules';

/** Action chips: theme tokens only (Block red, Warn amber, Allow neutral). */
export const ACTION_CHIP_SX: Record<DupAction, { backgroundColor: string; borderColor: string; color: string }> = {
    block: { backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)', color: 'var(--mui-palette-error-main)' },
    warn: { backgroundColor: 'var(--mui-palette-warning-soft)', borderColor: 'var(--mui-palette-warning-softBorder)', color: 'var(--crm-amber-700)' },
    allow: { backgroundColor: 'var(--mui-palette-background-subtle)', borderColor: 'var(--mui-palette-border-main)', color: 'var(--mui-palette-text-secondary)' },
};

/** Outlined icon button with the toolbar hover (CLAUDE.md §3.1); 40 px tap target. */
export const iconButtonSx = {
    width: 40,
    height: 40,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

/** Destructive icon button hover (CLAUDE.md §3.4). */
export const deleteIconButtonSx = {
    ...iconButtonSx,
    '&:hover': {
        color: 'var(--mui-palette-error-main)',
        backgroundColor: 'var(--mui-palette-error-soft)',
        borderColor: 'var(--mui-palette-error-softBorder)',
    },
} as const;

/** The fields rules may be on, per module, and the form fields they can't be on (with why). */
export interface RuleFields {
    fields: RuleFieldCatalog;
    unavailable: Record<DupModule, UnavailableField[]>;
}

/**
 * Every module's rule fields (CRM-462): the fixed catalog plus every other live field of the module's form (built-in
 * or custom), from the form configuration, as the server builds them. Null until the configuration has loaded.
 */
export function useRuleFields(): RuleFields | null {
    const configs = useFormConfigs();
    return useMemo(() => {
        if (!configs) return null;
        const live = (module: DupModule) =>
            // A sub-opportunity has no form of its own (CRM-477).
            (module === 'sub-opportunities' ? [] : (configs.fieldsByModule[module] ?? [])).filter((f) => !f.isDeleted && f.isActive !== false && f.isVisibleInForm);
        return buildRuleFieldCatalog(Object.fromEntries(DUP_MODULES.map((module) => [module, live(module)])));
    }, [configs]);
}

/** The rules as stored: without the field details compiling adds (`fieldSpec`). */
export const storedRules = (rules: readonly DuplicateRule[]): DuplicateRule[] =>
    rules.map((rule) => {
        const copy = { ...rule };
        delete copy.fieldSpec;
        return copy;
    });

/** The columns a rule's method can compare with in a target module (empty: that module can't be a target). */
export function targetFieldsFor(catalog: ModuleFieldCatalog, module: DupModule, field: string, method: MatchMethod, target: DupModule): string[] {
    const def = catalog[field];
    return def ? allowedTargetFields(module, field, def, method, target) : [];
}

/** Target modules a rule on `field` / `method` may compare with (allowed, and with at least one column). */
export function targetModulesFor(catalog: ModuleFieldCatalog, module: DupModule, field: string, method: MatchMethod): DupModule[] {
    return ALLOWED_TARGET_MODULES[module].filter((target) => targetFieldsFor(catalog, module, field, method, target).length > 0);
}

/** Default targets for a field / method: the module itself when it can be compared, else the first allowed one; every column. */
export function defaultTargets(catalog: ModuleFieldCatalog, module: DupModule, field: string, method: MatchMethod): DuplicateTarget[] {
    const modules = targetModulesFor(catalog, module, field, method);
    const first = modules.includes(module) ? module : modules[0];
    return first ? [{ module: first, fields: targetFieldsFor(catalog, module, field, method, first), scope: 'live' }] : [];
}

/** `r_` plus 10 lower-case letters / digits (the admin rule id format). */
export function newRuleId(): string {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    return `r_${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')}`;
}

/** A new admin rule on the module's first field. */
export function newRule(catalog: ModuleFieldCatalog, module: DupModule): DuplicateRule {
    const [field, def] = Object.entries(catalog)[0];
    const method = def.methods[0];
    return {
        id: newRuleId(),
        label: '',
        enabled: true,
        field,
        method,
        targets: defaultTargets(catalog, module, field, method),
        action: 'warn',
        onUpdate: 'whenChanged',
        builtIn: false,
    };
}
