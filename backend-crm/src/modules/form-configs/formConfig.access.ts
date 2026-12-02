import { CLOSES_LEAD_META_KEY, RATING_RULE_META_KEY } from '../leads/lead.rating.js';
import { NO_FOLLOW_UP_META_KEY, OPPORTUNITY_STAGES_META_KEY } from '../opportunities/opportunity.followUp.js';

/**
 * Who may change what in Form Customization (SEC-10). Dropdowns, fields, sections and Convert Lead sections belong to
 * the Customization admin area. The Rating & Response Rules pages (Automation area) save through the same option
 * endpoint, sending the option's whole `meta` with one rule key changed; an Automation-only admin may make exactly
 * that change and nothing else. Pure; unit tested in formConfig.access.test.ts.
 */

/**
 * The option meta keys the rules pages write: the Customer Response Rating rule and the Status "closes the lead"
 * (Leads › Rating Rules), the stages a response is offered at and "no follow-up" (Opportunities › Response Rules).
 */
export const AUTOMATION_RULE_META_KEYS: readonly string[] = [RATING_RULE_META_KEY, CLOSES_LEAD_META_KEY, OPPORTUNITY_STAGES_META_KEY, NO_FOLLOW_UP_META_KEY];

const RULE_KEYS: ReadonlySet<string> = new Set(AUTOMATION_RULE_META_KEYS);

/** JSON with object keys sorted, so two equal values compare equal whatever their key order. */
function canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (value && typeof value === 'object') {
        const entries = Object.entries(value as Record<string, unknown>)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
    }
    return JSON.stringify(value ?? null);
}

function parseMeta(json: string | null): Record<string, unknown> {
    if (!json) return {};
    try {
        const parsed: unknown = JSON.parse(json);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
        return {};
    }
}

/**
 * Whether an option update (PATCH /api/form-configs/options/:id) changes nothing but the rule meta keys: the name and
 * the default flag are left out or unchanged, and every other meta key keeps its stored value. `before` is the stored
 * option. A request that changes nothing at all also passes (it writes nothing).
 */
export function changesOnlyRuleMeta(
    input: { label?: string; meta?: Record<string, unknown> | null; isDefault?: boolean },
    before: { label: string; isDefault: boolean; metaJson: string | null },
): boolean {
    if (input.label !== undefined && input.label !== before.label) return false;
    if (input.isDefault !== undefined && input.isDefault !== before.isDefault) return false;
    if (input.meta === undefined) return true;
    const stored = parseMeta(before.metaJson);
    const next = input.meta ?? {};
    for (const key of new Set([...Object.keys(stored), ...Object.keys(next)])) {
        if (RULE_KEYS.has(key)) continue;
        if (canonical(stored[key]) !== canonical(next[key])) return false;
    }
    return true;
}
