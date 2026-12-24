import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import type { PermissionModule } from '../../roles/permissions.js';
import { accessLevel, canDo } from '../../shared/accessControl.js';
import { loadRenewals } from './renewals.screen.js';
import { loadSales } from './sales.screen.js';
import { SCREEN_KEYS, type ScreenBase, type ScreenDto, type ScreenKey } from './screen.types.js';
import { loadSupport } from './support.screen.js';
import { loadTeam } from './team.screen.js';
import { loadToday } from './today.screen.js';

/**
 * The fixed screens of the Dashboard page (Today, Sales, Support, Team, Renewals): what each can be narrowed by, who
 * sees its tab, and what answers it. A new screen is added here, in `SCREEN_KEYS` and with the widgets of its tab
 * (`TAB_WIDGETS`, dashboard.tabs.ts).
 */

type Viewer = Pick<AuthUser, 'role'>;

interface Screen extends Omit<ScreenDto, 'key'> {
    /** Whether the viewer's role gives it something to show. */
    open: (user: Viewer) => boolean;
    load: (body: unknown, user: AuthUser) => Promise<ScreenBase>;
}

const lists = (user: Viewer, ...modules: PermissionModule[]) => modules.some((module) => canDo(user, module, 'list'));

/** Sees other people's records in one of the modules: with only their own there is nobody to put side by side. */
const seesOthers = (user: Viewer, ...modules: PermissionModule[]) =>
    modules.some((module) => {
        const level = accessLevel(user, module, 'list');
        return level === 'all' || level === 'group';
    });

const SCREENS: Readonly<Record<ScreenKey, Screen>> = {
    today: { name: 'Today', people: false, period: false, tv: false, open: () => true, load: loadToday },
    sales: { name: 'Sales', people: true, period: true, tv: true, open: (user) => lists(user, 'opportunities', 'leads', 'quotations'), load: loadSales },
    support: { name: 'Support', people: true, period: true, tv: true, open: (user) => lists(user, 'tickets'), load: loadSupport },
    team: { name: 'Team', people: true, period: true, tv: true, open: (user) => seesOthers(user, 'opportunities', 'leads', 'activities', 'tickets'), load: loadTeam },
    renewals: { name: 'Renewals', people: true, period: false, tv: false, open: (user) => lists(user, 'contracts', 'opportunities'), load: loadRenewals },
};

/** The screen everyone has. */
export const FIRST_SCREEN: ScreenKey = 'today';

export const isScreenKey = (id: string | null | undefined): id is ScreenKey => SCREEN_KEYS.some((key) => key === id);

/** The screens the viewer's role opens, in tab order. */
export const screensFor = (user: Viewer): ScreenDto[] =>
    SCREEN_KEYS.filter((key) => SCREENS[key].open(user)).map((key) => {
        const { name, people, period, tv } = SCREENS[key];
        return { key, name, people, period, tv };
    });

/** What a screen shows now. 404 for a screen that doesn't exist, 403 for one the role doesn't open. */
export async function loadScreen(key: string, body: unknown, user: AuthUser): Promise<ScreenBase> {
    if (!isScreenKey(key)) throw HttpError.notFound('Dashboard not found');
    if (!SCREENS[key].open(user)) throw HttpError.forbidden('Your role doesn’t show the records of this dashboard.');
    return SCREENS[key].load(body, user);
}
