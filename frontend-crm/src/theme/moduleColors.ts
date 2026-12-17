/**
 * Module identity colors. Each CRM module has one hue, defined as CSS variables in color-scale.css
 * (`--crm-module-<key>-main|text|soft|border`) with separate light and dark values.
 *
 * Use them for a light tint that tells modules apart (search results, nav menus, drawer headers),
 * never for buttons, hovers, focus rings or links: those stay on the brand accent.
 */
export type ModuleKey =
    | 'leads'
    | 'opportunities'
    | 'quotations'
    | 'organizations'
    | 'contacts'
    | 'tickets'
    | 'contracts'
    | 'development-projects'
    | 'activities'
    | 'documents'
    | 'products'
    | 'referrals';

export interface ModuleColor {
    /** Icons, accent strips, dots. */
    main: string;
    /** Text that sits on the soft tint. */
    text: string;
    /** Tinted surface (badge, icon tile, header band). */
    soft: string;
    /** Border for tinted surfaces. */
    border: string;
}

const CSS_NAME: Record<ModuleKey, string> = {
    leads: 'leads',
    opportunities: 'opportunities',
    quotations: 'quotations',
    organizations: 'organizations',
    contacts: 'contacts',
    tickets: 'tickets',
    contracts: 'contracts',
    'development-projects': 'development-projects',
    activities: 'activities',
    documents: 'documents',
    products: 'products',
    referrals: 'referrals',
};

const build = (key: ModuleKey): ModuleColor => {
    const name = CSS_NAME[key];
    return {
        main: `var(--crm-module-${name}-main)`,
        text: `var(--crm-module-${name}-text)`,
        soft: `var(--crm-module-${name}-soft)`,
        border: `var(--crm-module-${name}-border)`,
    };
};

export const MODULE_COLORS: Record<ModuleKey, ModuleColor> = Object.fromEntries(
    (Object.keys(CSS_NAME) as ModuleKey[]).map((key) => [key, build(key)])
) as Record<ModuleKey, ModuleColor>;

export const getModuleColor = (key: ModuleKey): ModuleColor => MODULE_COLORS[key];

/** Module for a table / module id in any spelling ('quotations', 'line_items', 'quotes', …). */
export const moduleKeyFrom = (id: string | undefined): ModuleKey | undefined => {
    if (!id) return undefined;
    const compact = id.trim().toLowerCase().replace(/[-_\s]/g, '');
    if (compact === 'quotes') return 'quotations';
    return (Object.keys(CSS_NAME) as ModuleKey[]).find((key) => key.replace(/-/g, '') === compact);
};

/** The colour a chart mark of a module is drawn in: its identity hue, or the brand accent for an id that is no module. */
export const moduleMarkColor = (id: string | undefined): string => {
    const key = moduleKeyFrom(id);
    return key ? getModuleColor(key).main : 'var(--mui-palette-primary-main)';
};

/**
 * CSS variables that tint a DataTable rendered inside this element (DataTable reads them, falling back to its
 * neutral colors). Spread into the wrapper's `sx`: only the header takes the module tint; rows stay on the plain surface.
 */
export const moduleTableTintVars = (key: ModuleKey) => {
    // Mixed from -main onto the paper (both opaque, so frozen columns still cover what scrolls under them).
    const { main } = MODULE_COLORS[key];
    const mix = (percent: number) => `color-mix(in srgb, ${main} ${percent}%, var(--mui-palette-background-paper))`;
    return {
        '--crm-table-header-bg': mix(12),
        '--crm-table-header-border': mix(30),
    } as const;
};

/** Module for a route path such as `/leads/123`, or undefined for pages outside the CRM modules. */
const ROUTE_PREFIX: [string, ModuleKey][] = [
    ['/leads', 'leads'],
    ['/opportunities', 'opportunities'],
    // Sub-opportunities bill part of an opportunity (CRM-473): the opportunity's hue.
    ['/sub-opportunities', 'opportunities'],
    ['/quotations', 'quotations'],
    ['/organizations', 'organizations'],
    ['/contacts', 'contacts'],
    ['/tickets', 'tickets'],
    ['/contracts', 'contracts'],
    ['/development-projects', 'development-projects'],
    ['/activities', 'activities'],
    // The calendar shows activities (plus follow-ups and renewals).
    ['/calendar', 'activities'],
    ['/documents', 'documents'],
    ['/products', 'products'],
    ['/referrals', 'referrals'],
];

export const moduleForPath = (href: string): ModuleKey | undefined => {
    // `/activities?type=Call` and `/leads#notes` belong to their path's module.
    const path = href.split(/[?#]/, 1)[0];
    return ROUTE_PREFIX.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1];
};
