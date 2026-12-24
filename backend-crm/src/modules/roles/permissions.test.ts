import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ADMIN_AREA_KEYS } from './adminAreas.js';
import {
    accessSummary,
    describeModulePermissions,
    FULL_PERMISSIONS,
    levelLabel,
    levelsFor,
    maxLevel,
    openLevel,
    normalizePermissions,
    OWN_RECORDS_PERMISSIONS,
    PERMISSION_MODULE_BY_KEY,
    PERMISSION_MODULES,
    uniformPermissions,
} from './permissions.js';
import { legacyRole } from './roleDefaults.js';
import { rolesToSeed } from './roleSeed.js';

describe('normalizePermissions', () => {
    it('fills every module and action, unknown values as None', () => {
        const p = normalizePermissions({ leads: { view: 'all', edit: 'bogus' }, nope: { view: 'all' } });
        for (const m of PERMISSION_MODULES) assert.deepEqual(Object.keys(p[m.key]).sort(), [...m.actions].sort(), m.key);
        assert.equal(p.leads.view, 'all');
        assert.equal(p.leads.edit, 'none');
        assert.equal(p.contacts.view, 'none');
        assert.equal((p as Record<string, unknown>).nope, undefined);
    });

    it('leaves every action but Export independent of View, which is the list only (CRM-480)', () => {
        const p = normalizePermissions({
            leads: { view: 'own', edit: 'all', delete: 'all', create: 'all' },
            contacts: { view: 'none', create: 'all', edit: 'all', delete: 'own', export: 'all', import: 'all', bulk: 'all' },
        });
        assert.equal(p.leads.edit, 'all');
        assert.equal(p.leads.delete, 'all');
        assert.equal(p.leads.create, 'all');
        assert.deepEqual(p.contacts, { view: 'none', create: 'all', edit: 'all', delete: 'own', export: 'none', import: 'all', bulk: 'all' });
    });

    it('opens single records: the most generous of View, Edit and Delete, or All with View None and another right (CRM-486)', () => {
        const p = normalizePermissions({
            leads: { view: 'own', edit: 'group', delete: 'none' },
            contacts: { view: 'own', edit: 'none', delete: 'none' },
            organizations: { view: 'none', create: 'all' },
            tickets: { view: 'none', edit: 'own' },
            referrals: {},
        });
        assert.equal(openLevel(p, 'leads'), 'group');
        assert.equal(openLevel(p, 'contacts'), 'own');
        assert.equal(openLevel(p, 'organizations'), 'all');
        assert.equal(openLevel(p, 'tickets'), 'all');
        assert.equal(openLevel(p, 'referrals'), 'none');
        assert.equal(maxLevel('own', 'all'), 'all');
    });

    it('turns Own into All where the action has no Own level', () => {
        const p = normalizePermissions({ products: { view: 'own', edit: 'own' }, leads: { view: 'all', create: 'own' } });
        assert.equal(p.products.view, 'all');
        assert.equal(p.products.edit, 'all');
        assert.equal(p.leads.create, 'all');
        assert.deepEqual(levelsFor(PERMISSION_MODULE_BY_KEY.products, 'view'), ['all', 'none']);
        assert.deepEqual(levelsFor(PERMISSION_MODULE_BY_KEY.leads, 'create'), ['all', 'none']);
        assert.deepEqual(levelsFor(PERMISSION_MODULE_BY_KEY.leads, 'edit'), ['all', 'group', 'own', 'none']);
    });

    it('offers Group on owned modules only and turns it into All where it is not offered', () => {
        const p = normalizePermissions({
            leads: { view: 'group', edit: 'all', delete: 'own' },
            contacts: { view: 'own', edit: 'group' },
            products: { view: 'group', edit: 'group' },
        });
        assert.equal(p.leads.view, 'group');
        assert.equal(p.leads.edit, 'all');
        assert.equal(p.leads.delete, 'own');
        assert.equal(p.contacts.edit, 'group');
        assert.equal(p.products.view, 'all');
        assert.equal(p.products.edit, 'all');
        assert.equal(uniformPermissions('group').leads.view, 'group');
        assert.equal(uniformPermissions('group').products.view, 'all');
        assert.equal(levelLabel('view', 'group'), 'Group');
    });
});

/**
 * Modules with no importer: Documents are read-only; development projects carry files and a version loop;
 * sub-opportunities are made one by one from their opportunity.
 */
const NO_IMPORT_MODULES = new Set(['documents', 'development-projects', 'sub-opportunities']);
/** Modules with no list Bulk action menu: read-only Documents and Sub-opportunities. */
const NO_BULK_MODULES = new Set(['documents', 'sub-opportunities']);

describe('PERMISSION_MODULES', () => {
    it('gives every module Export, every module but read-only Documents and Development Projects Import, in column order', () => {
        for (const m of PERMISSION_MODULES) {
            assert.ok(m.actions.includes('export'), m.key);
            assert.equal(m.actions.includes('import'), !NO_IMPORT_MODULES.has(m.key), m.key);
            assert.equal(FULL_PERMISSIONS[m.key].export, 'all', m.key);
        }
        assert.deepEqual(PERMISSION_MODULE_BY_KEY.documents.actions, ['view', 'export']);
        assert.deepEqual(PERMISSION_MODULE_BY_KEY.quotations.actions, ['view', 'create', 'edit', 'delete', 'export', 'import', 'bulk']);
    });
});

describe('Sub-opportunities (CRM-639)', () => {
    it('have their own View, Create, Edit and Export (never deleted, imported or bulk-edited), owned like other records', () => {
        const sub = PERMISSION_MODULE_BY_KEY['sub-opportunities'];
        assert.deepEqual(sub.actions, ['view', 'create', 'edit', 'export']);
        assert.deepEqual(levelsFor(sub, 'view'), ['all', 'group', 'own', 'none']);
        assert.deepEqual(levelsFor(sub, 'create'), ['all', 'none']);
        assert.deepEqual(FULL_PERMISSIONS['sub-opportunities'], { view: 'all', create: 'all', edit: 'all', export: 'all' });
        assert.deepEqual(OWN_RECORDS_PERMISSIONS['sub-opportunities'], { view: 'own', create: 'all', edit: 'own', export: 'all' });
    });

    it('stand apart from Opportunities: a role may hold one without the other', () => {
        const accountant = normalizePermissions({ 'sub-opportunities': { view: 'all', edit: 'all' } });
        assert.equal(openLevel(accountant, 'sub-opportunities'), 'all');
        assert.equal(openLevel(accountant, 'opportunities'), 'none');
        const sales = normalizePermissions({ opportunities: { view: 'all', create: 'all', edit: 'all' } });
        assert.equal(openLevel(sales, 'sub-opportunities'), 'none');
    });
});

describe('Edit after sub-opportunity (CRM-694)', () => {
    it('is a Yes / No right of Opportunities only, on with full access, off for own-records roles', () => {
        for (const m of PERMISSION_MODULES) assert.equal(m.actions.includes('editParent'), m.key === 'opportunities', m.key);
        assert.deepEqual(levelsFor(PERMISSION_MODULE_BY_KEY.opportunities, 'editParent'), ['all', 'none']);
        assert.equal(FULL_PERMISSIONS.opportunities.editParent, 'all');
        assert.equal(OWN_RECORDS_PERMISSIONS.opportunities.editParent, 'none');
    });

    it('is No until an admin turns it on, and No while Edit is None', () => {
        assert.equal(normalizePermissions({ opportunities: { edit: 'all' } }).opportunities.editParent, 'none');
        assert.equal(normalizePermissions({ opportunities: { edit: 'own', editParent: 'all' } }).opportunities.editParent, 'all');
        const noEdit = normalizePermissions({ opportunities: { edit: 'none', editParent: 'all' } });
        assert.equal(noEdit.opportunities.editParent, 'none');
        assert.equal(openLevel(noEdit, 'opportunities'), 'none');
    });
});

describe('Bulk action (CRM-490)', () => {
    it('is Yes / No on every module with a list Bulk action menu (not Documents or Sub-opportunities), independent of View', () => {
        for (const m of PERMISSION_MODULES) assert.equal(m.actions.includes('bulk'), !NO_BULK_MODULES.has(m.key), m.key);
        assert.deepEqual(levelsFor(PERMISSION_MODULE_BY_KEY.leads, 'bulk'), ['all', 'none']);
        assert.equal(normalizePermissions({ leads: { bulk: 'own' } }).leads.bulk, 'all');
        assert.equal(normalizePermissions({ leads: { view: 'none', edit: 'all', bulk: 'all' } }).leads.bulk, 'all');
        assert.equal(normalizePermissions({ leads: { view: 'all' } }).leads.bulk, 'none');
        assert.equal(FULL_PERMISSIONS.leads.bulk, 'all');
        assert.equal(OWN_RECORDS_PERMISSIONS.leads.bulk, 'all');
        assert.equal(uniformPermissions('none').leads.bulk, 'none');
        assert.equal(levelLabel('bulk', 'all'), 'Yes');
    });

    it('opens no record on its own: with View None it needs another right to open records', () => {
        assert.equal(openLevel(normalizePermissions({ leads: { view: 'none', bulk: 'all' } }), 'leads'), 'none');
        assert.equal(openLevel(normalizePermissions({ leads: { view: 'none', bulk: 'all', edit: 'own' } }), 'leads'), 'all');
    });
});

describe('module rights (Development Projects: Send versions, Test & close)', () => {
    it('are Yes / No, given by Full access only, and independent of View', () => {
        const dp = PERMISSION_MODULE_BY_KEY['development-projects'];
        assert.deepEqual(levelsFor(dp, 'develop'), ['all', 'none']);
        assert.equal(FULL_PERMISSIONS['development-projects'].develop, 'all');
        assert.equal(OWN_RECORDS_PERMISSIONS['development-projects'].develop, 'none');
        assert.equal(uniformPermissions('group')['development-projects'].test, 'none');
        assert.equal(normalizePermissions({ 'development-projects': { view: 'none', develop: 'all' } })['development-projects'].develop, 'all');
        assert.equal(normalizePermissions({ 'development-projects': { view: 'own', develop: 'all' } })['development-projects'].develop, 'all');
        assert.equal(PERMISSION_MODULE_BY_KEY.leads.actions.includes('develop'), false);
    });
});

describe('legacy roles (what each role name gave before Admin › Roles)', () => {
    it('keeps the old access', () => {
        assert.deepEqual(legacyRole('Admin'), {
            name: 'Admin',
            adminPanel: true,
            adminAreas: [...ADMIN_AREA_KEYS],
            fullAdmin: true,
            superAdmin: false,
            permissions: FULL_PERMISSIONS,
            exportRowLimit: null,
        });
        assert.equal(legacyRole('Administrator').adminPanel, true);
        assert.deepEqual(legacyRole('Administrator').permissions, OWN_RECORDS_PERMISSIONS);
        assert.deepEqual(legacyRole('Director - Operations').permissions, FULL_PERMISSIONS);
        assert.equal(legacyRole('super admin').superAdmin, true);
        const rep = legacyRole('Sales Executive');
        assert.equal(rep.adminPanel, false);
        assert.deepEqual([rep.adminAreas, rep.fullAdmin], [[], false]);
        assert.equal(rep.permissions.leads.view, 'own');
        assert.equal(rep.permissions.leads.create, 'all');
        assert.equal(rep.permissions.referrals.view, 'all');
        assert.equal(rep.permissions.referrals.edit, 'own');
        assert.equal(rep.permissions.products.edit, 'all');
        assert.equal(accessSummary(false, rep.permissions), 'own-records');
        assert.equal(accessSummary(false, FULL_PERMISSIONS), 'all-records');
        assert.equal(accessSummary(true, rep.permissions), 'admin');
    });
});

describe('rolesToSeed', () => {
    it('seeds the old roles and every held role into an empty table, once each', () => {
        const rows = rolesToSeed([], ['Sales Executive', 'sales executive', 'Director - Operations', '  ']);
        const names = rows.map((r) => r.name);
        assert.equal(names[0], 'Super Admin');
        assert.ok(names.includes('Admin'));
        assert.ok(names.includes('Sales Manager'));
        assert.ok(names.includes('Sales Executive'));
        assert.equal(names.filter((n) => n.toLowerCase() === 'sales executive').length, 1);
        // The held hyphen spelling is the seeded en-dash role, not a second one.
        assert.equal(names.filter((n) => n.toLowerCase().startsWith('director')).length, 1);
        assert.equal(rows.find((r) => r.name === 'Super Admin')?.isSystem, true);
        assert.equal(rows.find((r) => r.name === 'Admin')?.adminPanel, true);
    });

    it('afterwards adds only Super Admin and held roles no row matches (a deleted role is not brought back)', () => {
        const rows = rolesToSeed(['Super Admin', 'Admin', 'Sales Executive'], ['admin', 'Sales Executive', 'Typed In SQL']);
        assert.deepEqual(
            rows.map((r) => r.name),
            ['Typed In SQL'],
        );
        assert.equal(JSON.parse(rows[0].permissionsJson).leads.view, 'own');
    });
});

describe('describeModulePermissions', () => {
    it('reads as the editor shows it', () => {
        assert.equal(
            describeModulePermissions(PERMISSION_MODULE_BY_KEY.leads, OWN_RECORDS_PERMISSIONS.leads),
            'View: Own · Create: Yes · Edit: Own · Delete: Own · Export: Yes · Import: Yes · Bulk action: Yes',
        );
        assert.equal(describeModulePermissions(PERMISSION_MODULE_BY_KEY.products, FULL_PERMISSIONS.products), 'View: All · Create: Yes · Edit: All · Delete: All · Export: Yes · Import: Yes · Bulk action: Yes');
        assert.equal(describeModulePermissions(PERMISSION_MODULE_BY_KEY.documents, FULL_PERMISSIONS.documents), 'View: All · Export: Yes');
    });
});
