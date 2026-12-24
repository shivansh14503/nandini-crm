import type { ScreenKey } from '@/types/dashboardScreens.types';

/**
 * The cards a built-in tab had nothing to say on when it was last read on this device. Until it is read again their room
 * isn't drawn, so that the page doesn't jump when the first numbers arrive.
 */

const keyOf = (tab: ScreenKey) => `crm:dashboard:hidden:${tab}`;

export function hiddenBefore(tab: ScreenKey): readonly string[] {
    try {
        const ids: unknown = JSON.parse(window.localStorage.getItem(keyOf(tab)) ?? '[]');
        return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
    } catch {
        return [];
    }
}

export function keepHidden(tab: ScreenKey, ids: readonly string[]): void {
    try {
        window.localStorage.setItem(keyOf(tab), JSON.stringify(ids));
    } catch {
        // Storage refused it: the page is drawn in full first, as on the first visit.
    }
}
