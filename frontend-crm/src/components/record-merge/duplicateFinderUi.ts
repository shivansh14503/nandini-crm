import { FIELD_CATALOG, MODULE_LABELS, MODULE_NOUNS } from '@/lib/duplicates/catalog';
import { DEFAULT_RULES, describeRule } from '@/lib/duplicates/rules';
import type { SeriesModule } from '@/types/documentSeries.types';
import type { FinderModule, FinderRule } from '@/types/duplicates.types';

/** Duplicate finder (DAT-02 PR 1, Admin › Data › Duplicates only): shared labels and styles of the finder, its group cards and the Dismissed tab. */

export const FINDER_MODULE_LABEL: Record<FinderModule, string> = {
    leads: MODULE_LABELS.leads,
    contacts: MODULE_LABELS.contacts,
    organizations: MODULE_LABELS.organizations,
};

export const FINDER_MODULE_SERIES: Record<FinderModule, SeriesModule> = { leads: 'lead', contacts: 'contact', organizations: 'organization' };

/** "lead" / "organization". */
export const finderNoun = (module: FinderModule): string => MODULE_NOUNS[module].noun;

/** "A lead you can't open". */
export const hiddenRecordLabel = (module: FinderModule): string => {
    const { noun, article } = MODULE_NOUNS[module];
    return `${article.charAt(0).toUpperCase()}${article.slice(1)} ${noun} you can't open`;
};

/** The rule's plain-language description: from its targets when the server sends them, else from the built-in rule. */
export function finderRuleDescription(module: FinderModule, rule: FinderRule): string | null {
    const targets = rule.targets ?? DEFAULT_RULES[module].find((r) => r.id === rule.id)?.targets;
    if (!targets || targets.length === 0) return null;
    // A "Same value" rule's field comes from the form (CRM-462): its label and kind travel with the rule.
    const catalog =
        rule.fieldLabel && rule.valueType
            ? { [module]: { ...FIELD_CATALOG[module], [rule.field]: { label: rule.fieldLabel, kind: 'value' as const, methods: ['value' as const], valueType: rule.valueType } } }
            : FIELD_CATALOG;
    return describeRule({ field: rule.field, method: rule.method, targets }, module, catalog);
}

/** Most of a phone number or email hidden, for the Dismissed list ("+91•••••4567", "ra•••@acme.in"). */
export function maskValue(value: string | null | undefined): string {
    const v = (value ?? '').trim();
    if (!v) return '';
    const at = v.indexOf('@');
    if (at > 0) return `${v.slice(0, Math.min(2, at))}•••${v.slice(at)}`;
    if (v.length <= 6) return `${v.slice(0, 1)}•••${v.slice(-1)}`;
    return `${v.slice(0, 3)}•••${v.slice(-4)}`;
}

/** Outlined action button with the standard toolbar hover (CLAUDE.md §3.1); 40 px tap target. */
export const outlinedActionSx = {
    minHeight: 40,
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.8rem',
    borderRadius: '8px',
    color: 'var(--crm-slate-700)',
    borderColor: 'var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

/** "Not duplicates" / "Ignore this value": outlined, with the destructive hover (CLAUDE.md §3.4). */
export const dismissActionSx = {
    ...outlinedActionSx,
    '&:hover': {
        color: 'var(--mui-palette-error-main)',
        backgroundColor: 'var(--mui-palette-error-soft)',
        borderColor: 'var(--mui-palette-error-softBorder)',
    },
} as const;

/** Solid confirm button of a dismissal (deep red in both modes, white text). */
export const dangerConfirmSx = {
    minHeight: 40,
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.82rem',
    borderRadius: '8px',
    boxShadow: 'none',
    color: '#ffffff',
    background: 'var(--crm-fill-red-700)',
    '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
} as const;

/** Small neutral chip ("4 records", "Oversized"). */
export const chipSx = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0.5,
    px: 1,
    py: 0.25,
    borderRadius: '999px',
    fontSize: '0.7rem',
    fontWeight: 700,
    whiteSpace: 'nowrap',
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    color: 'var(--mui-palette-text-secondary)',
} as const;

export const warnChipSx = {
    ...chipSx,
    borderColor: 'var(--mui-palette-warning-softBorder)',
    backgroundColor: 'var(--mui-palette-warning-soft)',
    color: 'var(--crm-amber-700)',
} as const;
