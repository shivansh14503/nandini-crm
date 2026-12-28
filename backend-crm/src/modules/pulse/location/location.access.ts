import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { roleOf } from '../../shared/accessControl.js';
import { sees, sightOf, type Sight } from '../pulse.access.js';

/**
 * Whose location a person sees and may ask for (CRM-728): that of the people whose activity they see, never somebody above
 * them, once their role has the right to it (Admin › Roles › Pulse).
 */
export const locationSightOf = (user: Pick<AuthUser, 'role' | 'username'>): Sight => (roleOf(user).pulse.location ? sightOf(user) : { kind: 'nobody' });

/** 403 unless `user` may see where `username` is; whom they may locate otherwise. */
export function assertLocates(user: Pick<AuthUser, 'role' | 'username'>, username: string): Sight {
    const sight = locationSightOf(user);
    if (!sees(sight, username)) throw HttpError.forbidden(sight.kind === 'everyone' ? 'You can’t see the location of somebody above you.' : 'You can’t see the location of this person.');
    return sight;
}

export const NOT_LOCATED_MESSAGE = 'Locations aren’t recorded. An admin can switch them on in Pulse › Settings.';
