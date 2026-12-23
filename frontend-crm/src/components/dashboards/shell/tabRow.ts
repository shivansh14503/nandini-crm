import type { DashboardSummaryDto } from '@/types/dashboard.types';

/** The saved dashboards among the tabs of the Dashboard page: which of them have one, and which fit. Pure. */

/**
 * The saved dashboards with a tab of their own, the newest last: the ones the viewer made or their role was given, and the
 * one the page opens on. Any other that is open stands after them until it is left.
 */
export function tabsOf(saved: readonly DashboardSummaryDto[], open: string, homeId: string): DashboardSummaryDto[] {
    const made = ({ createdAt }: DashboardSummaryDto) => createdAt ?? '';
    const kept = saved.filter(({ id, tab }) => tab || id === homeId).sort((a, b) => made(a).localeCompare(made(b)));
    return [...kept, ...saved.filter((dashboard) => dashboard.id === open && !kept.includes(dashboard))];
}

/**
 * Which of the tabs fit into `room`, each with its width: the open one always, then the one the page opens on, then the newest
 * first, because the one that was just made is the one looked for. The others are in the menu.
 */
export function tabsThatFit(tabs: readonly { id: string; width: number }[], room: number, { open, homeId }: { open: string; homeId: string }, gap: number): Set<string> {
    const weight = (id: string) => (id === open ? 2 : id === homeId ? 1 : 0);
    const newest = [...tabs].reverse().sort((a, b) => weight(b.id) - weight(a.id));
    const fit = new Set<string>();
    let left = room;
    for (const { id, width } of newest) {
        if (id !== open && width + gap > left) break;
        fit.add(id);
        left -= width + gap;
    }
    return fit;
}
