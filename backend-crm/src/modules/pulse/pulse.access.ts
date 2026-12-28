import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { usernamesAbove } from '../roles/hierarchy.js';
import { isLoaded, reportsOf } from '../roles/roleRegistry.js';
import { roleOf } from '../shared/accessControl.js';
import type { PulseSettings } from './pulse.setting.js';

/**
 * Whose activity a person may see (Pulse, CRM-687 and CRM-711), by their role in Admin › Roles (roles/pulseRights.ts):
 * everyone, the people below them in Reports to, or nobody. Never somebody above them (roles/hierarchy.ts, CRM-724): an
 * admin doesn't see a Super Admin, nor anybody their own managers. Their own day (in My Profile) is up to the Pulse setting.
 */

/** The admin area that changes the Pulse settings and reads who viewed whose activity. It doesn't see any activity itself. */
export const PULSE_AREA = 'pulse' as const;

/** `above`: whom even who sees everyone doesn't see. */
export type Sight = { kind: 'everyone'; above: string[] } | { kind: 'people'; usernames: string[] } | { kind: 'nobody' };

export function sightOf(user: Pick<AuthUser, 'role' | 'username'>): Sight {
    const { pulse, superAdmin } = roleOf(user);
    // While nobody knows who is above whom, only a Super Admin has nobody above them.
    if (!isLoaded() && !superAdmin) return { kind: 'nobody' };
    const above = usernamesAbove(user);
    if (pulse.view === 'all') return { kind: 'everyone', above };
    const usernames = pulse.view === 'team' ? reportsOf(user.username).filter((name) => !includesName(above, name)) : [];
    return usernames.length ? { kind: 'people', usernames } : { kind: 'nobody' };
}

/** Whether they may take what they see out as a file. */
export const mayExport = (user: Pick<AuthUser, 'role'>): boolean => roleOf(user).pulse.export;

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const includesName = (names: readonly string[], username: string) => names.some((name) => sameName(name, username));

export const sees = (sight: Sight, username: string): boolean => (sight.kind === 'everyone' ? !includesName(sight.above, username) : sight.kind === 'people' && includesName(sight.usernames, username));

/** 403 for somebody who may see no one's activity. */
export function assertSeesPeople(sight: Sight): void {
    if (sight.kind === 'nobody') throw HttpError.forbidden('Pulse is for managers and admins. Your own day is in My Profile.');
}

export function assertMayExport(user: Pick<AuthUser, 'role'>): void {
    if (!mayExport(user)) throw HttpError.forbidden('Your role can’t export from Pulse. Ask an admin.');
}

/** 403 unless `user` may see the day of `username`: their own while the setting allows it, and that of the people they see. */
export function assertSeesDayOf(user: Pick<AuthUser, 'role' | 'username'>, username: string, access: PulseSettings['access']): void {
    const sight = sightOf(user);
    if (sees(sight, username)) return;
    if (access.ownDay && sameName(user.username, username)) return;
    throw HttpError.forbidden(sight.kind === 'everyone' ? 'You can’t see the activity of somebody above you.' : 'You can see the activity of the people who report to you.');
}
