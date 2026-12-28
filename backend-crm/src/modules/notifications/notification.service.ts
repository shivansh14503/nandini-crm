import { prisma } from '../../config/prisma.js';
import type { Notification, Prisma } from '../../generated/prisma/client.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { text, toIso } from '../../utils/mappers.js';
import { invalidateUnreadCounts } from './notification.producer.js';
import { formatNotificationCursor, notificationListQuerySchema } from './notification.validator.js';
import { ADMIN_INTEGRATIONS_ENTITY_MODULE, ADMIN_INTEGRATIONS_PAGE, PEOPLE_CALENDAR_PROBLEMS_ENTITY_ID } from '../calendar-sync/connection.constants.js';
import { alertPath, AUDIT_LOG_ENTITY_MODULE, AUDIT_LOG_PAGE } from '../security-alerts/alertLinks.js';
import { SYSTEM_HEALTH_ENTITY_MODULE, systemHealthPath } from '../system-health/systemHealthLinks.js';
import { APPROVALS_ENTITY_MODULE, APPROVALS_PAGE } from '../approvals/approval.constants.js';
import { JOBS_ENTITY_MODULE, JOBS_PAGE } from '../jobs/jobsLinks.js';
import { PROFILE_ENTITY_MODULE, PROFILE_SECURITY_PAGE } from '../profile/profile.links.js';
import { MY_360_ENTITY_MODULE, MY_360_PAGE } from '../employee-360/employee360.links.js';
import { DASHBOARD_ENTITY_MODULE, DASHBOARD_PAGE } from '../pulse/pulse.links.js';
import { HELPDESK_TEAMS_ENTITY_MODULE, HELPDESK_TEAMS_PAGE } from '../email-to-ticket/emailToTicket.constants.js';

/**
 * The signed-in user's notifications (navbar bell). Personal rows: every query is limited to `username =` the caller,
 * nothing is audited. The unread count is cached in Redis (an open tab polls it every minute, which must not reach
 * SQL Server every minute). Every write to a user's notifications drops their cached count, the nightly job and
 * every Redis reconnect drop them all, and a count read from SQL is cached only if no write dropped the key meanwhile
 * (`cacheService.getOrSetGuarded`). Opening the bell reads the count from SQL and caches that, and marking read
 * always drops the caller's count, so a user can always bring a wrong badge back in line.
 */

/**
 * Seconds the unread count stays cached. Long on purpose: writes, the 00:20 nightly job and Redis reconnects drop it,
 * so the TTL is only a safety net, and a polled count never expires (and wakes the database) in the night.
 */
export const UNREAD_COUNT_TTL_SECONDS = 24 * 60 * 60;

/** `Notification` in frontend-crm/src/types: empty values are '' (not null). */
export interface NotificationDto {
    id: string;
    /**
     * activity_reminder | activity_assigned | activity_invited | contract_renewal | calendar_sync_issue |
     * calendar_sync_error | calendar_invites_held | integration_secret_expiring | booking_created | records_transferred |
     * security_alert | system_health | workers_down | dev_project_update | dev_project_reminder | workflow_alert | approval_request | approval_decision |
     * sla_alert | ticket_email | helpdesk_mailbox_issue | pulse_reminder | work_handed_over | new_sign_in (notification.kinds.ts)
     */
    kind: string;
    title: string;
    body: string;
    /** A CRM module key (activities, contracts, leads…) or admin-integrations | audit-log | system-health | jobs, '' when none. */
    entityModule: string;
    entityId: string;
    /** ISO instant the notification is about (activity start, renewal reminder), '' when none. */
    dueAt: string;
    /** Username of who caused it, or 'system'. */
    actor: string;
    /** ISO instant, '' while unread. */
    readAt: string;
    createdAt: string;
    /** Where a click goes in the app, '' when nowhere. */
    href: string;
}

export interface NotificationPage {
    data: NotificationDto[];
    /** Pass as `before` for the next (older) page; null on the last page. */
    nextCursor: string | null;
    unreadCount: number;
}

/**
 * App route of the record a notification is about: activities open in the calendar's drawer. Page-level targets come
 * first: `admin-integrations` → Admin › Integrations › Calendar & email (calendar_sync_issue, integration_secret_expiring; the People tab filtered to calendar
 * problems for the daily digest); `audit-log` → Admin › Audit Log's Alerts tab with the alert open (security_alert);
 * `system-health` → Admin › System Health on the warning's tab (system_health; entityId `storage` | `backups`);
 * `jobs` → Admin › Jobs Monitor (workers_down); `approvals` → the Approvals page with the request open
 * (approval_request); `helpdesk-teams` → Admin › Service setup › Helpdesk Teams (helpdesk_mailbox_issue); `dashboard` → the
 * Dashboard's Today tab (pulse_reminder); `profile` → My Profile › Security (new_sign_in); `my-360` → their own 360 page (work_handed_over). A CRM record
 * opens its page (workflow_alert: any module), except that how an approval request ended (approval_decision, CRM-681)
 * opens the record's drawer on its list: `/<module>?record=<id>`.
 */
/** CRM modules whose records have their own page (`/<module>/<id>`). */
const RECORD_PAGE_MODULES: ReadonlySet<string> = new Set([
    'leads',
    'opportunities',
    'quotations',
    'organizations',
    'contacts',
    'products',
    'tickets',
    'contracts',
    'referrals',
    'development-projects',
]);

export function notificationHref(entityModule: string | null, entityId: string | null, kind?: string): string {
    if (entityModule === ADMIN_INTEGRATIONS_ENTITY_MODULE) {
        return entityId === PEOPLE_CALENDAR_PROBLEMS_ENTITY_ID ? `${ADMIN_INTEGRATIONS_PAGE}?tab=people&issue=calendar_problem` : `${ADMIN_INTEGRATIONS_PAGE}?tab=calendar`;
    }
    if (entityModule === AUDIT_LOG_ENTITY_MODULE) return entityId ? alertPath(entityId) : `${AUDIT_LOG_PAGE}?tab=alerts`;
    if (entityModule === SYSTEM_HEALTH_ENTITY_MODULE) return systemHealthPath(entityId);
    if (entityModule === JOBS_ENTITY_MODULE) return JOBS_PAGE;
    if (entityModule === APPROVALS_ENTITY_MODULE) return entityId ? `${APPROVALS_PAGE}?request=${encodeURIComponent(entityId)}` : APPROVALS_PAGE;
    if (entityModule === HELPDESK_TEAMS_ENTITY_MODULE) return HELPDESK_TEAMS_PAGE;
    if (entityModule === DASHBOARD_ENTITY_MODULE) return DASHBOARD_PAGE;
    if (entityModule === MY_360_ENTITY_MODULE) return MY_360_PAGE;
    if (entityModule === PROFILE_ENTITY_MODULE) return PROFILE_SECURITY_PAGE;
    if (!entityId) return '';
    const id = encodeURIComponent(entityId);
    if (entityModule === 'activities') return `/calendar?activity=${id}`;
    // Sub-opportunities' decisions open their page: their list's drawer opens only from its rows.
    if (kind === 'approval_decision' && entityModule === 'sub-opportunities') return `/sub-opportunities/${id}`;
    if (kind === 'approval_decision' && entityModule && RECORD_PAGE_MODULES.has(entityModule)) return `/${entityModule}?record=${id}`;
    if (entityModule && RECORD_PAGE_MODULES.has(entityModule)) return `/${entityModule}/${id}`;
    return '';
}

export function toNotificationDto(row: Notification): NotificationDto {
    return {
        id: row.id,
        kind: row.kind,
        title: row.title,
        body: text(row.body),
        entityModule: text(row.entityModule),
        entityId: text(row.entityId),
        dueAt: row.dueAt ? toIso(row.dueAt) : '',
        actor: text(row.actor),
        readAt: row.readAt ? toIso(row.readAt) : '',
        createdAt: toIso(row.createdAt),
        href: notificationHref(row.entityModule, row.entityId, row.kind),
    };
}

/**
 * The user's unread count, from Redis when cached (falls through to SQL while Redis is down). `refresh` reads SQL
 * whatever is cached and caches that (the list: opening the bell corrects a wrong badge).
 */
function unreadCountOf(username: string, refresh = false): Promise<number> {
    return cacheService.getOrSetGuarded(
        CACHE_KEYS.notificationsUnread(username),
        UNREAD_COUNT_TTL_SECONDS,
        () => prisma.notification.count({ where: { username, readAt: null } }),
        { refresh },
    );
}

export const notificationService = {
    /** `GET /`: newest first, keyset-paged by (createdAt, id). Its `unreadCount` is read from SQL (not polled). */
    async list(query: unknown, user: AuthUser): Promise<NotificationPage> {
        const { unreadOnly, limit, before } = notificationListQuerySchema.parse(query ?? {});
        const and: Prisma.NotificationWhereInput[] = [{ username: user.username }];
        if (unreadOnly) and.push({ readAt: null });
        if (before) and.push({ OR: [{ createdAt: { lt: before.createdAt } }, { createdAt: before.createdAt, id: { lt: before.id } }] });
        const [rows, unreadCount] = await Promise.all([
            prisma.notification.findMany({ where: { AND: and }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1 }),
            unreadCountOf(user.username, true),
        ]);
        const page = rows.slice(0, limit);
        return {
            data: page.map(toNotificationDto),
            nextCursor: rows.length > limit ? formatNotificationCursor(page[page.length - 1]) : null,
            unreadCount,
        };
    },

    /** `GET /unread-count` (polled by the bell). */
    async unreadCount(user: AuthUser): Promise<{ count: number }> {
        return { count: await unreadCountOf(user.username) };
    },

    /**
     * `POST /:id/read`: idempotent; an already-read notification keeps its first read time. Drops the caller's cached
     * count even when nothing changed (it may have missed an invalidation while Redis was unreachable).
     */
    async markRead(id: string, user: AuthUser): Promise<{ id: string; readAt: string }> {
        const row = await prisma.notification.findFirst({ where: { id, username: user.username }, select: { id: true, readAt: true } });
        if (!row) throw HttpError.notFound('Notification not found');
        if (row.readAt) {
            await invalidateUnreadCounts([user.username]);
            return { id: row.id, readAt: toIso(row.readAt) };
        }
        const now = new Date();
        const { count } = await prisma.notification.updateMany({ where: { id, username: user.username, readAt: null }, data: { readAt: now } });
        await invalidateUnreadCounts([user.username]);
        if (count === 0) {
            // Read in another tab in the meantime.
            const again = await prisma.notification.findFirst({ where: { id, username: user.username }, select: { readAt: true } });
            return { id, readAt: again?.readAt ? toIso(again.readAt) : toIso(now) };
        }
        return { id, readAt: toIso(now) };
    },

    /** `POST /read-all`: drops the caller's cached count even when no row was unread (see markRead). */
    async markAllRead(user: AuthUser): Promise<{ updated: number }> {
        const { count } = await prisma.notification.updateMany({ where: { username: user.username, readAt: null }, data: { readAt: new Date() } });
        await invalidateUnreadCounts([user.username]);
        return { updated: count };
    },
};
