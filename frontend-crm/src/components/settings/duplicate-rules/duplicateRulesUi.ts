import { ALLOWED_TARGET_MODULES, FIELD_CATALOG, TARGET_FIELDS, valueKindOf } from '@/lib/duplicates/catalog';
import type { DupAction, DuplicateRule, DuplicateTarget, DupModule, MatchMethod } from '@/lib/duplicates/rules';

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

/** The columns a rule's method can compare with in a target module (empty: that module can't be a target). */
export function targetFieldsFor(module: DupModule, field: string, method: MatchMethod, target: DupModule): string[] {
    const def = FIELD_CATALOG[module][field];
    if (!def) return [];
    return TARGET_FIELDS[valueKindOf(method, def.kind)][target] ?? [];
}

/** Target modules a rule on `field` / `method` may compare with (allowed, and with at least one column). */
export function targetModulesFor(module: DupModule, field: string, method: MatchMethod): DupModule[] {
    return ALLOWED_TARGET_MODULES[module].filter((target) => targetFieldsFor(module, field, method, target).length > 0);
}

/** Default targets for a field / method: the module itself when it can be compared, else the first allowed one; every column. */
export function defaultTargets(module: DupModule, field: string, method: MatchMethod): DuplicateTarget[] {
    const modules = targetModulesFor(module, field, method);
    const first = modules.includes(module) ? module : modules[0];
    return first ? [{ module: first, fields: targetFieldsFor(module, field, method, first), scope: 'live' }] : [];
}

/** `r_` plus 10 lower-case letters / digits (the admin rule id format). */
export function newRuleId(): string {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    return `r_${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')}`;
}

/** A new admin rule on the module's first field. */
export function newRule(module: DupModule): DuplicateRule {
    const [field, def] = Object.entries(FIELD_CATALOG[module])[0];
    const method = def.methods[0];
    return {
        id: newRuleId(),
        label: '',
        enabled: true,
        field,
        method,
        targets: defaultTargets(module, field, method),
        action: 'warn',
        onUpdate: 'whenChanged',
        builtIn: false,
    };
}
