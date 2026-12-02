import type { MassModuleKey } from './massAction.modules.js';

/**
 * The items of a leaver record transfer (SEC-11, Jira CRM-222), shared by the selection (leaver.selection.ts), the
 * runner and the service: `"<module>:<id>"` per record, `"activity-series:<id>"` per repeating activity series.
 */

/** The modules a leaver transfer moves, in the order a run walks them (records before their activities). */
export const LEAVER_MODULES = [
    'leads',
    'opportunities',
    'quotations',
    'contracts',
    'tickets',
    'organizations',
    'contacts',
    'partner-companies',
    'referrals',
    'activities',
] as const satisfies readonly MassModuleKey[];
export type LeaverModuleKey = (typeof LEAVER_MODULES)[number];

export const LEAVER_SCOPES = ['open', 'all'] as const;
export type LeaverScope = (typeof LEAVER_SCOPES)[number];

/** The item prefix of a repeating activity series in a leaver run (`activity-series:<seriesId>`). */
export const SERIES_ITEM = 'activity-series';

export const isLeaverModule = (key: string): key is LeaverModuleKey => (LEAVER_MODULES as readonly string[]).includes(key);

/** `"leads:abc"` → `{ module: 'leads', id: 'abc' }` (null when it isn't an item of a leaver run). */
export function parseLeaverItem(item: string): { module: LeaverModuleKey | typeof SERIES_ITEM; id: string } | null {
    const at = item.indexOf(':');
    if (at <= 0) return null;
    const module = item.slice(0, at);
    const id = item.slice(at + 1);
    if (!id || (module !== SERIES_ITEM && !isLeaverModule(module))) return null;
    return { module: module as LeaverModuleKey | typeof SERIES_ITEM, id };
}
