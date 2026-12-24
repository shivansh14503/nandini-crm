import { hashKey, type QueryKey } from '@tanstack/react-query';
import { ADMIN_SESSIONS_QUERY_KEY } from './useSessionsAdmin';
import { systemHealthKeys } from './useSystemHealth';

/** The query keys of everything a dashboard reads live. */
export const SCREEN_KEY = ['dashboard-screen'] as const;
export const RECORDS_KEY = ['dashboard-records'] as const;
export const WIDGET_RUN_KEY = ['dashboard-widget'] as const;
export const RECENT_KEY = ['dashboard-recent'] as const;
export const ATTENTION_KEY = ['dashboard-attention'] as const;

/** What the refresh reads again, the admin widgets' reads included. */
const LIVE_KEYS: readonly (readonly string[])[] = [SCREEN_KEY, RECORDS_KEY, WIDGET_RUN_KEY, RECENT_KEY, ATTENTION_KEY, systemHealthKeys.diagnostics(), ADMIN_SESSIONS_QUERY_KEY];

export const isDashboardLive = ({ queryKey }: { queryKey: readonly unknown[] }) => LIVE_KEYS.some((key) => key.every((part, i) => queryKey[i] === part));

/** The reads somebody asked for by pressing Refresh, until each has been answered: the server answers those past its cache. */
const pressed = new Set<string>();
export const askFresh = (key: QueryKey): void => void pressed.add(hashKey(key));
/** Reads, past the server's cache when somebody asked for it; a second try after a failed one still is. */
export async function readFresh<T>(key: QueryKey, read: (fresh: boolean) => Promise<T>): Promise<T> {
    const hash = hashKey(key);
    const answer = await read(pressed.has(hash));
    pressed.delete(hash);
    return answer;
}

/**
 * The page refreshes itself: what is on screen is read again this often while the tab is in front (a tab in the
 * background waits until it is looked at again, and then reads what has got old). The server's own cache lasts as long, so
 * a refresh costs little.
 */
export const DASHBOARD_REFRESH_MS = 120_000;
export const DASHBOARD_LIVE = { staleTime: 60_000, refetchInterval: DASHBOARD_REFRESH_MS, refetchIntervalInBackground: false, refetchOnWindowFocus: true } as const;
