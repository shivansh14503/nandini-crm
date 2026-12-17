import { recentViewsService } from '../../services/recentViews.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { isGlobalSearchCategory, type GlobalSearchCategory } from '../search/search.catalog.js';
import { searchService } from '../search/search.service.js';
import { RECENTLY_OPENED_MODULES } from './dashboard.builtins.js';

/**
 * "Recently opened" (dashboard redesign, Jira CRM-598): the records the user opened last, across modules, so they can
 * pick up where they left off. The views are the ones record pages already keep (`RecentView`); each record shows as
 * the search box shows a result (the admin's title and subtitle), and only while the user may still open it.
 */

/** Records the widget lists. */
export const RECENT_ROWS = 8;
/** Views read to find them: some may be deleted since, or no longer open to the user. */
const RECENT_SCAN = 40;

export interface RecentlyOpenedRow {
    module: GlobalSearchCategory;
    recordId: string;
    title: string;
    subtitle: string;
    /** The record's stage or status; null for none. */
    meta: string | null;
    href: string;
    openedAt: string;
}

export interface RecentlyOpenedDto {
    rows: RecentlyOpenedRow[];
}

export async function loadRecentlyOpened(user: AuthUser): Promise<RecentlyOpenedDto> {
    const views = (await recentViewsService.latest(user.id, RECENTLY_OPENED_MODULES, RECENT_SCAN)).flatMap((view) =>
        isGlobalSearchCategory(view.module) ? [{ ...view, module: view.module }] : [],
    );
    const modules = [...new Set(views.map((view) => view.module))];
    const cards = await Promise.all(
        modules.map((module) =>
            searchService.cards(
                module,
                views.filter((view) => view.module === module).map((view) => view.recordId),
                user,
            ),
        ),
    );
    const cardOf = new Map(cards.flat().map((card) => [`${card.category}:${card.id.toLowerCase()}`, card]));
    const rows = views.flatMap((view): RecentlyOpenedRow[] => {
        const card = cardOf.get(`${view.module}:${view.recordId.toLowerCase()}`);
        return card ? [{ module: view.module, recordId: card.id, title: card.title, subtitle: card.subtitle, meta: card.meta ?? null, href: card.href, openedAt: view.viewedAt.toISOString() }] : [];
    });
    return { rows: rows.slice(0, RECENT_ROWS) };
}
