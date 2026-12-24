import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { hasAdminArea } from '../shared/accessControl.js';
import type { PulseSettings } from './pulse.setting.js';

/**
 * Whose activity a person may see (Pulse, CRM-687): an admin with the Monitoring area sees everyone, a manager the people
 * below them in Reports to, anybody else nobody but themselves (their own day, in My Profile).
 */

export const PULSE_AREA = 'monitoring' as const;

export type Sight = { kind: 'everyone' } | { kind: 'people'; usernames: string[] } | { kind: 'nobody' };

export function sightOf(user: Pick<AuthUser, 'role' | 'username'>, access: PulseSettings['access']): Sight {
    if (hasAdminArea(user, PULSE_AREA)) return { kind: 'everyone' };
    const usernames = access.managers ? reportsOf(user.username) : [];
    return usernames.length ? { kind: 'people', usernames } : { kind: 'nobody' };
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const sees = (sight: Sight, username: string): boolean => sight.kind === 'everyone' || (sight.kind === 'people' && sight.usernames.some((name) => sameName(name, username)));

/** 403 for somebody who may see no one's activity. */
export function assertSeesPeople(sight: Sight): void {
    if (sight.kind === 'nobody') throw HttpError.forbidden('Pulse is for managers and admins. Your own day is in My Profile.');
}

/** 403 unless `user` may see the day of `username`: their own while the setting allows it, and that of the people they see. */
export function assertSeesDayOf(user: Pick<AuthUser, 'role' | 'username'>, username: string, access: PulseSettings['access']): void {
    if (sees(sightOf(user, access), username)) return;
    if (access.ownDay && sameName(user.username, username)) return;
    throw HttpError.forbidden('You can see the activity of the people who report to you.');
}
