import type { Widget } from '@/types/dashboard.types';
import { DASHLET_SPECS } from './specs';

/** What somebody set on a built-in dashlet, as its panel takes it; with nothing set, what the dashlet comes with. Pure. */

const specOf = ({ source }: Pick<Widget, 'source'>) => (source.kind === 'builtin' ? DASHLET_SPECS[source.widgetKey] : null);

/** The pieces it shows, in order, of `all` its panel can draw. One there no longer is, is left out. */
export function partsOf<K extends string>(widget: Pick<Widget, 'source' | 'options'>, all: readonly K[]): K[] {
    const known = (keys: readonly string[] | null | undefined) => [...new Set(keys)].flatMap((key) => all.find((other) => other === key) ?? []);
    const picked = known(widget.options?.parts);
    if (picked.length) return picked;
    const standard = known(specOf(widget)?.parts?.standard);
    return standard.length ? standard : [...all];
}

/** The figure it goes by, of `all` there are; null = the one that is picked beside it on the board. */
export function measureOf<K extends string>(widget: Pick<Widget, 'source' | 'options'>, all: readonly K[]): K | null {
    const key = widget.options?.measure ?? specOf(widget)?.measures?.standard;
    return all.find((other) => other === key) ?? null;
}

/** Rows its list shows before "Show all": as many as somebody set, else as many as it is `made` for. */
export const limitOf = (widget: Pick<Widget, 'source' | 'rows'>, made = specOf(widget)?.rows ?? 10): number => widget.rows ?? made;
