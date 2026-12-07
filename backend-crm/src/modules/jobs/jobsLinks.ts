/**
 * Where a jobs notification opens (SYS-02): Admin › Jobs Monitor. Free of imports, so the notification service (bell
 * links) and the workers watch can both use it.
 */

/** Notification entityModule of a `workers_down` alert (no entity id). */
export const JOBS_ENTITY_MODULE = 'jobs';
export const JOBS_PAGE = '/admin/jobs';
