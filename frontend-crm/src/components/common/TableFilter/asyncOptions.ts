import { useQueries } from '@tanstack/react-query';
import type { FilterCondition, FilterFieldDef, FilterOption } from './types';

/**
 * Labels of the values of server-searched `options` fields (`searchOptions` / `resolveOptions`), so chips, the
 * Recent list and the dialog's chosen values show names instead of ids. Filled by every search answer and by
 * `useResolveOptionLabels`; read by `optionLabel` (and so by `describeCondition`).
 */
const labelCache = new Map<string, string>();
const cacheKey = (fieldKey: string, value: string) => `${fieldKey}\u0000${value}`;

export function rememberOptionLabels(fieldKey: string, options: readonly FilterOption[]): void {
    for (const o of options) labelCache.set(cacheKey(fieldKey, o.value), o.label);
}

/** What naming a value takes of a field (a Filter dialog field, or a condition builder field). */
export type OptionLabelField = Pick<FilterFieldDef, 'key' | 'labelOf'> & { options?: readonly FilterOption[] };

/** The label of one value: the field's fixed options, else its own `labelOf`, else a label the server gave, else the value itself. */
export function optionLabel(field: OptionLabelField, value: string): string {
    return field.options?.find((o) => o.value === value)?.label ?? field.labelOf?.(value) ?? labelCache.get(cacheKey(field.key, value)) ?? value;
}

/**
 * Asks `resolveOptions` for the labels of chosen values not seen yet (in every given set of conditions), and
 * re-renders the caller once they arrive. Values the server doesn't return keep showing as they are.
 */
export function useResolveOptionLabels(byKey: Map<string, FilterFieldDef>, conditionSets: readonly (Record<string, FilterCondition> | undefined)[]): void {
    const missing = new Map<string, Set<string>>();
    for (const conditions of conditionSets) {
        for (const [key, c] of Object.entries(conditions ?? {})) {
            const field = byKey.get(key);
            if (field?.kind !== 'options' || !field.resolveOptions) continue;
            for (const value of c.values ?? []) {
                if (labelCache.has(cacheKey(key, value))) continue;
                if (!missing.has(key)) missing.set(key, new Set());
                missing.get(key)!.add(value);
            }
        }
    }
    useQueries({
        queries: [...missing].map(([key, values]) => {
            const list = [...values].sort();
            const resolve = byKey.get(key)!.resolveOptions!;
            return {
                queryKey: ['table-filter-option-labels', key, list] as const,
                queryFn: async ({ signal }: { signal?: AbortSignal }) => {
                    const options = await resolve(list, signal);
                    rememberOptionLabels(key, options);
                    return options;
                },
                staleTime: Infinity,
                retry: false,
            };
        }),
    });
}
