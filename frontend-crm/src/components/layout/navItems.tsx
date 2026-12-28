import { Box } from '@mui/material';
import HomeIcon from '@mui/icons-material/Home';
import { getModuleColor, moduleForPath } from '@/theme/moduleColors';
import { ROUTES } from '@/config/constants';
import { hasAdminArea } from '@/utils/adminRoles';
import type { AdminAreaKey } from '@/config/adminPages';
import { levelOf, type PermissionModule } from '@/utils/permissions';
import type { User } from '@/types/auth.types';

export interface NavLinkItem {
    label: string;
    href: string;
    /**
     * Nested routes under this item. The navbar shows them in a flyout to the right (hover, or tap / click the
     * chevron, or ArrowRight); the phone / tablet menu shows them as an inline expandable list. The item's own
     * label still links to `href`.
     */
    children?: readonly NavLinkItem[];
    /** Shown only to roles holding this admin area (`hasAdminArea`, SEC-10); see `navGroupsFor`. */
    adminArea?: AdminAreaKey;
    /** Shown only when the role may view this module (Admin › Roles); see `navGroupsFor`. */
    module?: PermissionModule;
    /** Shown only to who sees other people's activity, while it is recorded (Pulse, CRM-688). */
    pulse?: true;
    /** Shown only to who has people below them (`access.employees`, CRM-746). */
    employees?: true;
}

export interface NavGroup {
    label: string;
    icon?: React.ReactNode;
    items: readonly NavLinkItem[];
}

/**
 * Main navigation: navbar pills on wide screens, the menu drawer on phones and tablets. Only pages that exist are
 * listed: Categories and Stock Movements come back with their pages (admin
 * plan in docs/build-plan.md, Phase 19).
 */
export const NAV_ITEMS: readonly NavGroup[] = [
    {
        label: 'Home',
        icon: <HomeIcon fontSize="small" />,
        items: [
            { label: 'Dashboard', href: '/dashboard' },
            { label: 'My Activities', href: `${ROUTES.ACTIVITIES}?mine=1`, module: 'activities' },
            { label: 'Calendar', href: ROUTES.CALENDAR, module: 'activities' },
            { label: 'Reports', href: ROUTES.REPORTS },
            { label: 'My 360', href: ROUTES.MY_360 },
            { label: 'Employees', href: ROUTES.EMPLOYEES, employees: true },
            { label: 'Pulse', href: ROUTES.PULSE, pulse: true },
            { label: 'Email Templates', href: ROUTES.EMAIL_TEMPLATES },
        ],
    },
    {
        label: 'Sales',
        items: [
            { label: 'Leads', href: '/leads', module: 'leads' },
            {
                label: 'Opportunities',
                href: '/opportunities',
                module: 'opportunities',
                // Invoices raised against part of an opportunity (CRM-473); not in the Opportunities list itself. Their
                // own View in Admin › Roles (CRM-639).
                children: [{ label: 'Sub-opportunities', href: ROUTES.SUB_OPPORTUNITIES, module: 'sub-opportunities' }],
            },
            { label: 'Quotations', href: '/quotations', module: 'quotations' },
            { label: 'Organizations', href: '/organizations', module: 'organizations', children: [{ label: 'Customer Health', href: ROUTES.CUSTOMER_HEALTH, module: 'organizations' }] },
            { label: 'Contacts', href: '/contacts', module: 'contacts' },
        ],
    },
    {
        label: 'Support',
        items: [
            { label: 'Tickets', href: ROUTES.TICKETS, module: 'tickets' },
            { label: 'Contracts', href: ROUTES.CONTRACTS, module: 'contracts' },
            { label: 'Development Projects', href: ROUTES.DEVELOPMENT_PROJECTS, module: 'development-projects' },
            { label: 'Helpdesk Teams', href: ROUTES.ADMIN_HELPDESK_TEAMS, adminArea: 'service' },
            { label: 'SLA Policies', href: ROUTES.ADMIN_SLA_POLICIES, adminArea: 'service' },
        ],
    },
    {
        label: 'Activities',
        items: [
            {
                label: 'All Activities',
                href: ROUTES.ACTIVITIES,
                module: 'activities',
                children: [
                    { label: 'Calls', href: `${ROUTES.ACTIVITIES}?type=Call` },
                    { label: 'Meetings', href: `${ROUTES.ACTIVITIES}?type=Meeting` },
                    { label: 'Tasks', href: `${ROUTES.ACTIVITIES}?type=Task` },
                    { label: 'Emails', href: `${ROUTES.ACTIVITIES}?type=Email` },
                ],
            },
            { label: 'Calendar', href: ROUTES.CALENDAR, module: 'activities' },
            { label: 'Documents', href: ROUTES.DOCUMENTS, module: 'documents' },
        ],
    },
    {
        label: 'Inventory',
        items: [
            { label: 'Product Catalog', href: '/products', module: 'products' },
        ],
    },
    {
        label: 'All',
        items: [
            { label: 'Referrals', href: ROUTES.REFERRALS, module: 'referrals' },
            { label: 'Integrations', href: ROUTES.ADMIN_INTEGRATIONS, adminArea: 'channels' },
        ],
    },
];

/**
 * The navigation a user sees: admin items are dropped for roles without their admin area, module items for
 * modules the role can't view (Admin › Roles), Pulse unless `pulse` (who sees other people's activity, while it is
 * recorded), Employees for who has nobody below them, and groups left empty by them. A hidden item's children that stay (Sub-opportunities for a role without the
 * Opportunities list) take its place.
 */
export function navGroupsFor(user: Pick<User, 'role' | 'access'> | null | undefined, pulse: boolean): readonly NavGroup[] {
    const permissions = user?.access?.permissions;
    const allowed = (item: NavLinkItem) =>
        (!item.pulse || pulse) && (!item.employees || user?.access?.employees) && (!item.adminArea || hasAdminArea(user, item.adminArea)) && (!item.module || !permissions || levelOf(permissions, item.module, 'view') !== 'none');
    const visible = (items: readonly NavLinkItem[]): NavLinkItem[] =>
        items.flatMap((item) => {
            const children = item.children ? visible(item.children) : undefined;
            if (!allowed(item)) return children ?? [];
            return [children ? { ...item, children } : item];
        });
    return NAV_ITEMS.map((group) => ({ ...group, items: visible(group.items) })).filter((group) => group.items.length > 0);
}

/** Small dot in the module's identity color; non-module items get an empty slot so labels stay aligned. */
export function ModuleDot({ href }: { href: string }) {
    const moduleKey = moduleForPath(href);
    return (
        <Box
            component="span"
            aria-hidden
            sx={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                flexShrink: 0,
                backgroundColor: moduleKey ? getModuleColor(moduleKey).main : 'transparent',
            }}
        />
    );
}
