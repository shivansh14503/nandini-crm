/**
 * Where a security alert opens (SEC-12): Admin › Audit Log's Alerts tab with the alert's drawer. Free of imports, so the
 * notification service (bell links) and the alert service (emails) can both use it.
 */

/** Notification entityModule of a security alert (entityId = the alert id). */
export const AUDIT_LOG_ENTITY_MODULE = 'audit-log';
export const AUDIT_LOG_PAGE = '/admin/audit-log';

/** `/admin/audit-log?tab=alerts&alert=<id>`. */
export const alertPath = (id: number | string): string => `${AUDIT_LOG_PAGE}?tab=alerts&alert=${encodeURIComponent(String(id))}`;
