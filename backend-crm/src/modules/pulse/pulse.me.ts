import type { AuthUser } from '../../types/user.types.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { locationSightOf } from './location/location.access.js';
import { mayExport, PULSE_AREA, sightOf, type Sight } from './pulse.access.js';
import { setsDailyGoals } from './pulse.goals.js';
import { loadPulse, recordsLocation } from './pulse.setting.js';

/** What the web app needs to know about Pulse and the signed-in person (GET /api/pulse/me). */
export interface PulseMeDto {
    enabled: boolean;
    /** Their activity is recorded: the web app sends beats. */
    recording: boolean;
    /** Their location is recorded once they say yes in their browser: the web app asks them. */
    locating: boolean;
    /** Whose activity they may see on the Pulse page. */
    sees: Sight['kind'];
    /** They may export it. */
    canExport: boolean;
    /** They may see where those people are, and ping them. */
    locates: boolean;
    /** They set the daily goals of somebody. */
    setsGoals: boolean;
    /** They change the Pulse settings and read the view log (admin area Pulse). */
    manages: boolean;
    /** They see their own day in My Profile. */
    ownDay: boolean;
}

export async function pulseMe(user: AuthUser, { impersonated = false } = {}): Promise<PulseMeDto> {
    const settings = await loadPulse();
    const { enabled, access } = settings;
    return {
        enabled,
        recording: enabled && !impersonated,
        locating: recordsLocation(settings) && !impersonated,
        sees: sightOf(user).kind,
        canExport: mayExport(user),
        locates: locationSightOf(user).kind !== 'nobody',
        setsGoals: setsDailyGoals(user),
        manages: hasAdminArea(user, PULSE_AREA),
        ownDay: enabled && access.ownDay,
    };
}
