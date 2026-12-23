import { useSearchParams } from 'next/navigation';
import type { DashboardFilterPick } from '@/types/dashboard.types';
import { linkedPick, linkPick, setStoredFilters, useStoredFilters } from '../filters/dashboardFilters';

/**
 * Whose records and which period the page shows. A link that says so wins; otherwise it is what was picked last on this
 * device, the same for every dashboard. A new pick is remembered and written into the address, so the address can be
 * passed on as it is.
 */
export function usePicks(): [DashboardFilterPick, (next: Partial<DashboardFilterPick>) => void] {
    const params = useSearchParams();
    const pick = { ...useStoredFilters(), ...linkedPick(params) };
    const change = (next: Partial<DashboardFilterPick>) => {
        const all = { ...pick, ...next };
        setStoredFilters(all);
        const url = new URL(window.location.href);
        linkPick(url.searchParams, all);
        window.history.replaceState(null, '', url);
    };
    return [pick, change];
}
