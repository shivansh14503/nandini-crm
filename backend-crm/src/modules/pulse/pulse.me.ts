import type { AuthUser } from '../../types/user.types.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { mayExport, PULSE_AREA, sightOf, type Sight } from './pulse.access.js';
import { setsDailyGoals } from './pulse.goals.js';
import { loadPulse } from './pulse.setting.js';

/** What the web app needs to know about Pulse and the signed-in person (GET /api/pulse/me). */
export interface PulseMeDto {
    enabled: boolean;
    /** Their activity is recorded: the web app sends beats. */
    recording: boolean;
    /** Whose activity they may see on the Pulse page. */
    sees: Sight['kind'];
    /** They may export it. */
    canExport: boolean;
    /** They set the daily goals of somebody. */
    setsGoals: boolean;
    /** They change the Pulse settings and read the view log (admin area Pulse). */
    manages: boolean;
    /** They see their own day in My Profile. */
    ownDay: boolean;
}

export async function pulseMe(user: AuthUser, { impersonated = false } = {}): Promise<PulseMeDto> {
    const { enabled, access } = await loadPulse();
    return {
        enabled,
        recording: enabled && !impersonated,
        sees: sightOf(user).kind,
        canExport: mayExport(user),
        setsGoals: setsDailyGoals(user),
        manages: hasAdminArea(user, PULSE_AREA),
        ownDay: enabled && access.ownDay,
    };
}
