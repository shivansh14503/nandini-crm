import { chargePublicLimit, publicLimiter } from '../../middlewares/publicRateLimit.js';
import { BOOKING_RATE_LIMITS } from './bookingLink.constants.js';

/**
 * Rate limits of the public booking page (BOOKING_RATE_LIMITS), on the public pages' limiter
 * (middlewares/publicRateLimit.ts: Redis, in process when Redis can't count, never unlimited).
 *
 * The per-IP limits are route middleware and count every request. The per-link limits (`chargeLink`) are charged by
 * the service only once a request is a real attempt: a live link and a valid query (slots), or a valid, unused slot
 * token this server signed (book). So junk requests (bad slug, empty body, honeypot, forged or expired token) only use
 * up their own IP's quota and can't lock a link's visitors out.
 */

export const bookingLimiters = {
    view: publicLimiter('ratelimit:booking-view', BOOKING_RATE_LIMITS.view),
    slotsPerIp: publicLimiter('ratelimit:booking-slots-ip', BOOKING_RATE_LIMITS.slotsPerIp),
    bookPerIp: publicLimiter('ratelimit:booking-book-ip', BOOKING_RATE_LIMITS.bookPerIp),
};

/** Per-link limits, keyed by the link's id (not the slug text a request names). */
const LINK_LIMITS = {
    slots: { name: 'slots-link', limit: BOOKING_RATE_LIMITS.slotsPerLink },
    book: { name: 'book-link', limit: BOOKING_RATE_LIMITS.bookPerLink },
} as const;

/** One hit on link `linkId`'s `kind` counter; throws PublicRateLimitError past the limit. */
export function chargeLink(kind: keyof typeof LINK_LIMITS, linkId: string): Promise<void> {
    const { name, limit } = LINK_LIMITS[kind];
    return chargePublicLimit(`ratelimit:booking-${name}:link:${linkId}`, limit);
}
