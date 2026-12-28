import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { mayExport, PULSE_AREA, sightOf, type Sight } from './pulse.access.js';
import { setsDailyGoals } from './pulse.goals.js';
import { acceptances, acceptNotice, hasAccepted } from './pulse.notice.js';
import { loadPulse } from './pulse.setting.js';

/** What the web app needs to know about Pulse and the signed-in person (GET /api/pulse/me). */
export interface PulseMeDto {
    enabled: boolean;
    /** Their activity is recorded: the web app sends beats. */
    recording: boolean;
    /**
     * What the CRM records about them; `toAccept` = nothing is recorded before they accept it. `ask` = the web app asks them
     * by itself: not the first time they are signed in (CRM-720). Null while Pulse is off.
     */
    notice: { text: string; toAccept: boolean; ask: boolean } | null;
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

export async function pulseMe(user: AuthUser, { impersonated = false, firstSignIn = false } = {}): Promise<PulseMeDto> {
    const { enabled, notice, access } = await loadPulse();
    const toAccept = enabled && !impersonated && !(await hasAccepted(user.id, notice.text));
    return {
        enabled,
        recording: enabled && !impersonated && !toAccept,
        notice: enabled ? { text: notice.text, toAccept, ask: toAccept && !firstSignIn } : null,
        sees: sightOf(user).kind,
        canExport: mayExport(user),
        setsGoals: setsDailyGoals(user),
        manages: hasAdminArea(user, PULSE_AREA),
        ownDay: enabled && access.ownDay,
    };
}

export async function acceptPulseNotice(user: AuthUser): Promise<PulseMeDto> {
    const { enabled, notice } = await loadPulse();
    if (enabled) await acceptNotice(user.id, notice.text);
    return pulseMe(user);
}

export interface NoticePersonDto {
    username: string;
    name: string;
    photoUrl: string | null;
    /** When they accepted the notice as it stands now; null when they haven't. */
    acceptedAt: string | null;
}

/** Everybody who signs in, those who haven't accepted the notice first (GET /api/pulse/notice/people). */
export async function noticeStatus(): Promise<NoticePersonDto[]> {
    const { notice } = await loadPulse();
    const [accepted, users] = await Promise.all([
        acceptances(notice.text),
        prisma.user.findMany({ where: { isActive: true, isGroupUser: false }, select: { id: true, username: true, fullName: true, photo: { select: { id: true } } }, orderBy: { fullName: 'asc' } }),
    ]);
    return users
        .map((user) => ({ username: user.username, name: user.fullName.trim() || user.username, photoUrl: photoUrlOf(user.photo?.id), acceptedAt: accepted.get(user.id)?.toISOString() ?? null }))
        .sort((a, b) => Number(a.acceptedAt !== null) - Number(b.acceptedAt !== null));
}
