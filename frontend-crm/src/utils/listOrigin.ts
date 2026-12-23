'use client';

import { useSearchParams } from 'next/navigation';

/**
 * The list a user started browsing from travels with them as `?from=/leads` while they hop from record to record
 * (drawer eye button → detail page → related module → that record's eye button → …). "Back to List" and the
 * module table's close button return there.
 */
export const LIST_ORIGIN_PARAM = 'from';

/** Only same-site paths are accepted, so the param can't send users to another site. */
export function sanitizeListOrigin(value: string | null | undefined): string | null {
    if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
    return value;
}

/** The global search results page (`/search?q=…`). */
const SEARCH_PATH = '/search';
/** The Dashboard page, whose address says which dashboard is open (`/dashboard?id=sales`). */
const DASHBOARD_PATH = '/dashboard';

const isPage = (origin: string | null | undefined, path: string) => Boolean(origin) && (origin === path || origin!.startsWith(`${path}?`));

/** True when the user started from the global search results page rather than a module list. */
export const isSearchOrigin = (origin: string | null | undefined): boolean => isPage(origin, SEARCH_PATH);
/** True when the user started from a dashboard. */
export const isDashboardOrigin = (origin: string | null | undefined): boolean => isPage(origin, DASHBOARD_PATH);

/** The origin carried in the current address, read at click time. */
const carriedOrigin = () => sanitizeListOrigin(new URLSearchParams(window.location.search).get(LIST_ORIGIN_PARAM));

/** The dashboard a form was opened from (an action on one of its rows); null when it was opened from anywhere else. */
export function getDashboardOrigin(): string | null {
    const carried = typeof window === 'undefined' ? null : carriedOrigin();
    return isDashboardOrigin(carried) ? carried : null;
}

/**
 * The list to come back to, read at click time: the origin already carried in the URL, else the current page's
 * module list (`/leads/123` → `/leads`, `/leads` → `/leads`). From the search results page or a dashboard it is that page
 * with its query (`/search?q=9811`), so returning there shows the same.
 */
export function getListOrigin(): string {
    if (typeof window === 'undefined') return '/';
    const carried = carriedOrigin();
    if (carried) return carried;
    const { pathname, search } = window.location;
    if (pathname === SEARCH_PATH || pathname === DASHBOARD_PATH) return `${pathname}${search}`;
    const firstSegment = window.location.pathname.split('/').filter(Boolean)[0];
    return firstSegment ? `/${firstSegment}` : '/';
}

const carrying = (href: string, origin: string) => `${href}${href.includes('?') ? '&' : '?'}${LIST_ORIGIN_PARAM}=${encodeURIComponent(origin)}`;

/** A record's detail href that remembers which list the user started from. */
export const withListOrigin = (href: string): string => carrying(href, getListOrigin());

/** A form's href that leads back to the dashboard the user started from (read at click time unless it is known); started from anywhere else, it stays as it is. */
export const withDashboardOrigin = (href: string, origin: string = getListOrigin()): string => (isDashboardOrigin(origin) ? carrying(href, origin) : href);

/** The list this detail page was reached from, else `fallback` (the record's own module list). */
export function useListOrigin(fallback: string): string {
    const params = useSearchParams();
    return sanitizeListOrigin(params.get(LIST_ORIGIN_PARAM)) ?? fallback;
}
