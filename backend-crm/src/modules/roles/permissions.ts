/**
 * Role permissions (Admin › Roles): what a role may do in each CRM module. Pure and dependency-free.
 *
 * Every module has seven actions (View, Create, Edit, Delete, Export, Import, Bulk action), each set to a level. View
 * is the module's list (table and list route) only; the other actions don't depend on it, except Export (see
 * normalizePermissions):
 *   - `all`  every record (for Create / Export / Import: allowed)
 *   - `group` records owned (`assignedTo`) or created by anyone who shares a security group with the user (Admin ›
 *            Security Groups; a parent group's members also see its sub-groups' records); offered where `own` is
 *   - `own`  only records the user owns (`assignedTo`) or created; offered only by modules whose records have an owner
 *   - `none` not allowed
 * A module only lists the actions it has: every module exports (CSV of the list); Documents are read-only (View and
 * Export only), Sub-opportunities have View, Create, Edit and Export, every other module also has Create, Edit, Delete
 * and Import (Development Projects: no Import), and
 * Bulk action (CRM-490: the list's Bulk action menu, Yes / No; its actions still need Edit or Delete, checked on each
 * record). A module may add rights of its own (MODULE_RIGHTS, allowed or not): Development Projects' Send versions and
 * Test & close, Opportunities' Edit after sub-opportunity.
 *
 * Mirrors frontend-crm/src/utils/permissions.ts; src/validators/contractSync.test.ts checks the two agree, so change
 * both together.
 */

export const ACCESS_LEVELS = ['all', 'group', 'own', 'none'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export const PERMISSION_ACTIONS = ['view', 'create', 'edit', 'delete', 'export', 'import', 'bulk', 'editParent', 'develop', 'test'] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const PERMISSION_ACTION_LABELS: Record<PermissionAction, string> = {
    view: 'View',
    create: 'Create',
    edit: 'Edit',
    delete: 'Delete',
    export: 'Export',
    import: 'Import',
    bulk: 'Bulk action',
    editParent: 'Edit after sub-opportunity',
    develop: 'Send versions',
    test: 'Test & close',
};

/** Rights only some modules have (shown apart from the common columns in Admin › Roles). */
export const MODULE_RIGHTS: ReadonlySet<PermissionAction> = new Set(['editParent', 'develop', 'test']);

/** Actions that are simply allowed or not (no "own records" / "group records" level). */
export const YES_NO_ACTIONS: ReadonlySet<PermissionAction> = new Set(['create', 'export', 'import', 'bulk', 'editParent', 'develop', 'test']);

export const PERMISSION_MODULE_KEYS = [
    'leads',
    'contacts',
    'organizations',
    'opportunities',
    'sub-opportunities',
    'quotations',
    'contracts',
    'tickets',
    'development-projects',
    'referrals',
    'activities',
    'documents',
    'products',
] as const;
export type PermissionModule = (typeof PERMISSION_MODULE_KEYS)[number];

export interface PermissionModuleDef {
    key: PermissionModule;
    label: string;
    /** Records have an owner (`assignedTo` / `createdBy`), so View / Edit / Delete can be limited to "Group" or "Own". */
    owned: boolean;
    /** The actions this module has, in column order. */
    actions: readonly PermissionAction[];
}

const CRUD: readonly PermissionAction[] = ['view', 'create', 'edit', 'delete'];
/** View, Create, Edit, Delete, Export, Import and Bulk action: what every module but Documents has. */
const ALL_ACTIONS: readonly PermissionAction[] = [...CRUD, 'export', 'import', 'bulk'];

export const PERMISSION_MODULES: readonly PermissionModuleDef[] = [
    { key: 'leads', label: 'Leads', owned: true, actions: ALL_ACTIONS },
    { key: 'contacts', label: 'Contacts', owned: true, actions: ALL_ACTIONS },
    { key: 'organizations', label: 'Organizations', owned: true, actions: ALL_ACTIONS },
    // Edit after sub-opportunity (CRM-694): once an opportunity has a sub-opportunity, Edit reaches it only with this right.
    { key: 'opportunities', label: 'Opportunities', owned: true, actions: [...ALL_ACTIONS, 'editParent'] },
    // Parts of an opportunity billed on their own (CRM-639). Owned by their opportunity's owner and creator. No Delete,
    // Import or Bulk action: they are made one by one from their opportunity and never deleted. Edit also marks Closed Won.
    { key: 'sub-opportunities', label: 'Sub-opportunities', owned: true, actions: ['view', 'create', 'edit', 'export'] },
    { key: 'quotations', label: 'Quotations', owned: true, actions: ALL_ACTIONS },
    { key: 'contracts', label: 'Contracts', owned: true, actions: ALL_ACTIONS },
    { key: 'tickets', label: 'Tickets', owned: true, actions: ALL_ACTIONS },
    // Owned by the developer (`assignedTo`) and the Support person who created it.
    // No import: projects are created one by one from the form. Send versions: may be picked as a project's Developer
    // and send versions; Test & close: tests versions and closes projects (Support).
    { key: 'development-projects', label: 'Development Projects', owned: true, actions: [...CRUD, 'export', 'bulk', 'develop', 'test'] },
    { key: 'referrals', label: 'Referrals', owned: true, actions: ALL_ACTIONS },
    { key: 'activities', label: 'Activities', owned: true, actions: ALL_ACTIONS },
    // Read-only list: documents are written by the opportunity form; ownership follows the opportunity.
    { key: 'documents', label: 'Documents', owned: true, actions: ['view', 'export'] },
    { key: 'products', label: 'Product Catalog', owned: false, actions: ALL_ACTIONS },
];

export const PERMISSION_MODULE_BY_KEY: Readonly<Record<PermissionModule, PermissionModuleDef>> = Object.fromEntries(
    PERMISSION_MODULES.map((m) => [m.key, m]),
) as Record<PermissionModule, PermissionModuleDef>;

export type ModulePermissions = Partial<Record<PermissionAction, AccessLevel>>;
export type RolePermissions = Record<PermissionModule, ModulePermissions>;

const RANK: Record<AccessLevel, number> = { none: 0, own: 1, group: 2, all: 3 };
const isLevel = (value: unknown): value is AccessLevel => typeof value === 'string' && (ACCESS_LEVELS as readonly string[]).includes(value);

/** The levels the editor offers for one action of one module. */
export function levelsFor(module: PermissionModuleDef, action: PermissionAction): readonly AccessLevel[] {
    if (YES_NO_ACTIONS.has(action) || !module.owned) return ['all', 'none'];
    return ACCESS_LEVELS;
}

/** The higher of two levels. */
export function maxLevel(a: AccessLevel, b: AccessLevel): AccessLevel {
    return RANK[a] >= RANK[b] ? a : b;
}

/**
 * A complete, consistent permission set from anything (stored JSON, a request body): every module and action is
 * present; an unknown or missing value is `none`; `own` / `group` become `all` where the action has no such level.
 * View only decides the module's list (CRM-480): Create, Edit, Delete, Import and a module's own rights stand on their
 * own, whatever View says. Export is the one action tied to it: it exports the list, so it is No while View is None.
 * Edit after sub-opportunity widens Edit, so it is No while Edit is None.
 */
export function normalizePermissions(input: unknown): RolePermissions {
    const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const result = {} as RolePermissions;
    for (const module of PERMISSION_MODULES) {
        const raw = (source[module.key] && typeof source[module.key] === 'object' ? source[module.key] : {}) as Record<string, unknown>;
        const out: ModulePermissions = {};
        for (const action of module.actions) {
            const value = raw[action];
            let level: AccessLevel = isLevel(value) ? value : 'none';
            if ((level === 'own' || level === 'group') && !levelsFor(module, action).includes(level)) level = 'all';
            out[action] = level;
        }
        if ((out.view ?? 'none') === 'none' && out.export) out.export = 'none';
        if ((out.edit ?? 'none') === 'none' && out.editParent) out.editParent = 'none';
        result[module.key] = out;
    }
    return result;
}

/**
 * Every action on every module at `level` (`own` / `group` only where offered, else `all`). A module's own rights
 * (MODULE_RIGHTS) are given only at `all`: Own / Group record access doesn't make someone a developer or tester.
 */
export function uniformPermissions(level: AccessLevel): RolePermissions {
    const raw: Record<string, Record<string, AccessLevel>> = {};
    for (const module of PERMISSION_MODULES) {
        raw[module.key] = {};
        for (const action of module.actions) {
            if (MODULE_RIGHTS.has(action)) raw[module.key][action] = level === 'all' ? 'all' : 'none';
            else raw[module.key][action] = (level === 'own' || level === 'group') && !levelsFor(module, action).includes(level) ? 'all' : level;
        }
    }
    return normalizePermissions(raw);
}

/** Full access: every action on every record (Super Admin, and roles that saw everything before Admin › Roles). */
export const FULL_PERMISSIONS: RolePermissions = uniformPermissions('all');
/**
 * Own records only, creating, exporting and importing allowed: every other role before Admin › Roles. Referrals were listed to
 * everyone (only editing and deleting were limited to their owner), so their View stays All.
 */
export const OWN_RECORDS_PERMISSIONS: RolePermissions = normalizePermissions({
    ...uniformPermissions('own'),
    referrals: { ...uniformPermissions('own').referrals, view: 'all' },
});

/** The level `permissions` give `action` on `module` (`none` for an action the module doesn't have). */
export function levelOf(permissions: RolePermissions, module: PermissionModule, action: PermissionAction): AccessLevel {
    return permissions[module]?.[action] ?? 'none';
}

/**
 * The records of `module` the role may open one at a time (record page, drawer, search, links, pickers, related lists,
 * duplicate matches). View is only the list (CRM-480, CRM-486):
 *   - View All / Group / Own: the most generous of View, Edit and Delete (a record the role may edit or delete opens);
 *   - View None while the role has any other right on the module (Create, Edit, Delete, Import, a module right; not
 *     Bulk action, which only acts through Edit / Delete): All,
 *     so any record reached by search, a link or a duplicate check opens, though the list stays hidden;
 *   - nothing at all on the module: None (the module is off for the role).
 */
export function openLevel(permissions: RolePermissions, module: PermissionModule): AccessLevel {
    const levels = permissions[module] ?? {};
    if ((levels.view ?? 'none') === 'none') {
        return Object.entries(levels).some(([action, level]) => action !== 'bulk' && level && level !== 'none') ? 'all' : 'none';
    }
    return (['view', 'edit', 'delete'] as const).reduce<AccessLevel>((level, action) => maxLevel(level, levelOf(permissions, module, action)), 'none');
}

/** Whether the two permission sets are the same after normalizing. */
export function samePermissions(a: unknown, b: unknown): boolean {
    return JSON.stringify(normalizePermissions(a)) === JSON.stringify(normalizePermissions(b));
}

/** How the editor names a level: Yes / No for Create, Export, Import and Bulk action; All / Group / Own / None otherwise. */
export function levelLabel(action: PermissionAction, level: AccessLevel): string {
    if (YES_NO_ACTIONS.has(action)) return level === 'none' ? 'No' : 'Yes';
    return level === 'all' ? 'All' : level === 'group' ? 'Group' : level === 'own' ? 'Own' : 'None';
}

/** Readable audit text for one module's levels, e.g. "View: All · Create: Yes · Edit: Own · Delete: None". */
export function describeModulePermissions(module: PermissionModuleDef, permissions: ModulePermissions): string {
    return module.actions.map((action) => `${PERMISSION_ACTION_LABELS[action]}: ${levelLabel(action, permissions[action] ?? 'none')}`).join(' · ');
}

export type RoleAccessSummary = 'admin' | 'all-records' | 'own-records' | 'custom';

/**
 * One-word summary of a role for lists and badges: `admin` (opens the admin panel), `all-records` (views every record
 * of every module), `own-records` (views as roles did before Admin › Roles: own records, every referral and product),
 * else `custom`.
 */
export function accessSummary(adminPanel: boolean, permissions: RolePermissions): RoleAccessSummary {
    if (adminPanel) return 'admin';
    if (PERMISSION_MODULES.every((m) => permissions[m.key].view === 'all')) return 'all-records';
    if (PERMISSION_MODULES.every((m) => permissions[m.key].view === OWN_RECORDS_PERMISSIONS[m.key].view)) return 'own-records';
    return 'custom';
}
