/**
 * Where a storage or backup warning opens (DAT-07 / DAT-08): Admin › System Health on the matching tab. Free of
 * imports, so the notification service (bell links) and the warning raise (emails) can both use it.
 */

/** Notification entityModule of a system health warning (entityId = the tab: `storage` | `backups`). */
export const SYSTEM_HEALTH_ENTITY_MODULE = 'system-health';
export const SYSTEM_HEALTH_PAGE = '/admin/system-health';
/** The page's tabs (`?tab=`); warnings open `storage` or `backups`, the page opens `diagnostics` when none is named. */
export const SYSTEM_HEALTH_TABS = ['diagnostics', 'storage', 'backups'] as const;
export type SystemHealthTab = (typeof SYSTEM_HEALTH_TABS)[number];

/** `/admin/system-health?tab=storage|backups` (anything else opens the Storage tab). */
export const systemHealthPath = (tab: string | null | undefined): string => `${SYSTEM_HEALTH_PAGE}?tab=${tab === 'backups' ? 'backups' : 'storage'}`;
