import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Quiet notifications (DAT-03): a mass update writes each record through its module's normal service, which would
 * send one bell notification per record (e.g. `activity_assigned` for the follow-up activity of every lead moved to
 * a new owner). Writes made inside `runWithQuietNotifications` send no per-record notifications: the producers check
 * `notificationsQuiet()` (notifyActivityParticipants). Audit entries, record events (outbox), reminders and the
 * calendar push are not affected.
 */
const storage = new AsyncLocalStorage<true>();

/** Runs `fn` with the per-record notifications of user writes turned off (every await inside it included). */
export function runWithQuietNotifications<T>(fn: () => T): T {
    return storage.run(true, fn);
}

/** True inside `runWithQuietNotifications`. */
export const notificationsQuiet = (): boolean => storage.getStore() === true;
