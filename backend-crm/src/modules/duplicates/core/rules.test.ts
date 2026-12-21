import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    compileRulesDoc,
    DEFAULT_RULES,
    defaultRulesDoc,
    defaultRulesFor,
    describeRule,
    DUP_MODULES,
    ensureFloors,
    RULES_DOC_VERSION,
    upgradeRulesDoc,
    rulesEqualDefaults,
    validateModuleRules,
    validateRulesDoc,
    type DuplicateRule,
    type DuplicateRulesDoc,
} from './rules.js';

const adminRule = (over: Partial<DuplicateRule> = {}): DuplicateRule => ({
    id: 'r_abcdefghij',
    label: 'Same office phone',
    enabled: true,
    field: 'officePhone',
    method: 'phone',
    targets: [{ module: 'contacts', fields: ['mobile', 'officePhone'], scope: 'live' }],
    action: 'warn',
    onUpdate: 'whenChanged',
    builtIn: false,
    ...over,
});

const withRule = (module: (typeof DUP_MODULES)[number], change: (rules: DuplicateRule[]) => DuplicateRule[]) => change(defaultRulesFor(module));
const messages = (issues: { message: string }[]) => issues.map((i) => i.message).join(' | ');

describe('default duplicate rules', () => {
    it('pass their own validation', () => {
        assert.deepEqual(validateRulesDoc(defaultRulesDoc()), []);
        for (const module of DUP_MODULES) assert.deepEqual(validateModuleRules(module, defaultRulesFor(module)), [], module);
    });

    it("map today's checks (ids, actions, when they run on an edit)", () => {
        const table = Object.fromEntries(
            DUP_MODULES.flatMap((m) => DEFAULT_RULES[m].map((r) => [r.id, `${r.method}/${r.action}/${r.onUpdate}${r.locked ? '/locked' : ''}`])),
        );
        assert.deepEqual(table, {
            'leads.mobile': 'phone/warn/whenChanged',
            'leads.email': 'email/warn/whenChanged',
            'leads.gstNumber': 'gstNumber/warn/whenChanged',
            'contacts.mobile': 'phone/warn/whenChanged',
            'contacts.email': 'email/warn/whenChanged',
            'organizations.legalName': 'exact/block/whenChanged/locked',
            'organizations.name': 'companyName/block/whenChanged',
            'organizations.gstNumber': 'gstNumber/warn/whenChanged',
            'organizations.pan': 'pan/warn/whenChanged',
            'organizations.email': 'email/warn/whenChanged',
            'referrals.mobile': 'phone/warn/whenChanged',
            'referrals.email': 'email/warn/whenChanged',
            'products.name': 'exact/block/whenChanged',
        });
        // Lead targets are open leads.
        assert.equal(DEFAULT_RULES.contacts[0].targets.find((t) => t.module === 'leads')?.scope, 'open');
        // No fuzzy rule is on by default.
        assert.ok(DUP_MODULES.every((m) => DEFAULT_RULES[m].every((r) => r.method !== 'fuzzyName')));
    });
});

describe('validateModuleRules', () => {
    it('takes Product Catalog rules on HSN code, manufacturer and similar product names (CRM-456)', () => {
        const product = (over: Partial<DuplicateRule>) => validateModuleRules('products', [...defaultRulesFor('products'), adminRule({ label: 'Same product', ...over })]);
        assert.deepEqual(product({ field: 'hsnCode', method: 'exact', targets: [{ module: 'products', fields: ['hsnCode'], scope: 'live' }] }), []);
        assert.deepEqual(product({ field: 'manufacturer', method: 'exact', action: 'block', targets: [{ module: 'products', fields: ['manufacturer'], scope: 'live' }] }), []);
        assert.deepEqual(product({ field: 'productName', method: 'fuzzyName', targets: [{ module: 'products', fields: ['productName'], scope: 'live' }] }), []);
        // An HSN code is never compared with another field's column.
        assert.match(messages(product({ field: 'hsnCode', method: 'exact', targets: [{ module: 'products', fields: ['manufacturer'], scope: 'live' }] })), /can only be compared on HSN code/);
    });

    it("doesn't let a similar-name rule block", () => {
        const fuzzy = adminRule({ field: 'name', method: 'fuzzyName', targets: [{ module: 'contacts', fields: ['name'], scope: 'live' }], action: 'block' });
        assert.match(messages(validateModuleRules('contacts', [...defaultRulesFor('contacts'), fuzzy])), /only warn or allow/);
        assert.deepEqual(validateModuleRules('contacts', [...defaultRulesFor('contacts'), { ...fuzzy, action: 'warn' }]), []);
    });

    it("doesn't let a floor be disabled, lowered or re-targeted, but lets it be renamed", () => {
        const floor = (change: Partial<DuplicateRule>) => withRule('organizations', (rules) => rules.map((r) => (r.id === 'organizations.legalName' ? { ...r, ...change } : r)));
        assert.notDeepEqual(validateModuleRules('organizations', floor({ enabled: false })), []);
        assert.notDeepEqual(validateModuleRules('organizations', floor({ action: 'warn' })), []);
        assert.notDeepEqual(validateModuleRules('organizations', floor({ targets: [{ module: 'organizations', fields: ['tradeName'], scope: 'live' }] })), []);
        assert.notDeepEqual(validateModuleRules('organizations', floor({ onUpdate: 'always' })), []);
        assert.deepEqual(validateModuleRules('organizations', floor({ label: 'Legal name taken' })), []);
        // The company-name rule may be lowered to warn.
        const lowered = withRule('organizations', (rules) => rules.map((r) => (r.id === 'organizations.name' ? { ...r, action: 'warn' as const } : r)));
        assert.deepEqual(validateModuleRules('organizations', lowered), []);
    });

    it("doesn't let a built-in be deleted or change its field or comparison", () => {
        assert.match(messages(validateModuleRules('contacts', defaultRulesFor('contacts').slice(1))), /can't be deleted/);
        const changed = withRule('contacts', (rules) => rules.map((r) => (r.id === 'contacts.mobile' ? { ...r, field: 'officePhone' } : r)));
        assert.match(messages(validateModuleRules('contacts', changed)), /field can't change/);
        const retargeted = withRule('contacts', (rules) => rules.map((r) => (r.id === 'contacts.mobile' ? { ...r, targets: [r.targets[0]], action: 'block' as const, onUpdate: 'always' as const } : r)));
        assert.deepEqual(validateModuleRules('contacts', retargeted), []);
    });

    it('limits targets to allowed modules and fields, and scopes to their rules', () => {
        const check = (over: Partial<DuplicateRule>, module: (typeof DUP_MODULES)[number] = 'contacts') =>
            messages(validateModuleRules(module, [...defaultRulesFor(module), adminRule(over)]));
        assert.match(check({ targets: [{ module: 'referrals', fields: ['mobile'], scope: 'live' }] }), /can't be compared with that module/);
        assert.match(check({ targets: [{ module: 'contacts', fields: ['emailAddress'], scope: 'live' }] }), /can only be compared on Mobile, Office phone/);
        assert.match(check({ targets: [{ module: 'contacts', fields: [], scope: 'live' }] }), /at least one field/);
        assert.match(check({ targets: [] }), /at least one module/);
        assert.match(check({ targets: [{ module: 'contacts', fields: ['mobile'], scope: 'open' }] }), /Only leads can be limited to open/);
        assert.match(
            check({ targets: [{ module: 'contacts', fields: ['mobile'], scope: 'live' }, { module: 'contacts', fields: ['officePhone'], scope: 'live' }] }),
            /listed twice/,
        );
        assert.match(check({ field: 'gstNumber' }), /can't be used in a Contacts rule/);
        assert.match(check({ method: 'email' }), /can't be compared that way/);
        assert.equal(check({ targets: [{ module: 'leads', fields: ['mobile', 'otherPhone'], scope: 'open' }] }), '');
        // Products compare only with products.
        assert.match(check({ id: 'r_0123456789', field: 'productName', method: 'exact', targets: [{ module: 'contacts', fields: ['name'], scope: 'live' }] }, 'products'), /can't be compared/);
    });

    it('checks admin ids, labels and the 20-rule limit', () => {
        const check = (rules: DuplicateRule[]) => messages(validateModuleRules('contacts', [...defaultRulesFor('contacts'), ...rules]));
        assert.match(check([adminRule({ id: 'r_ABCDEFGHIJ' })]), /r_ followed by 10/);
        assert.match(check([adminRule({ id: 'contacts.custom' })]), /r_ followed by 10/);
        assert.match(check([adminRule({ builtIn: true })]), /Only the rules that come with the CRM/);
        assert.match(check([adminRule({ label: '   ' })]), /Give the rule a name/);
        assert.match(check([adminRule({ label: 'x'.repeat(81) })]), /at most 80/);
        assert.match(check([adminRule(), adminRule()]), /same id/);
        // Off but one, so they don't overlap each other.
        const many = Array.from({ length: 19 }, (_, i) => adminRule({ id: `r_${String(i).padStart(10, '0')}`, enabled: i === 0 }));
        assert.match(check(many), /at most 20 rules/);
        assert.equal(check(many.slice(0, 18)), '');
    });

    it('refuses two enabled rules comparing one field the same way with one column (CRM-357), unless lenient', () => {
        const second = adminRule({ id: 'r_bbbbbbbbbb', label: 'Office phone again', targets: [{ module: 'contacts', fields: ['officePhone'], scope: 'live' }], action: 'block' });
        const list = [...defaultRulesFor('contacts'), adminRule(), second];
        const issues = validateModuleRules('contacts', list);
        assert.deepEqual(
            issues.map((i) => i.path),
            [
                [3, 'targets'],
                [2, 'targets'],
            ],
        );
        assert.match(issues[0].message, /"Same office phone" already compares Office phone with Contacts \(Office phone\)/);
        assert.match(issues[1].message, /"Office phone again" also compares/);
        // Turned off, a different column, or another comparison: fine.
        assert.deepEqual(validateModuleRules('contacts', [...defaultRulesFor('contacts'), adminRule(), { ...second, enabled: false }]), []);
        assert.deepEqual(validateModuleRules('contacts', [...defaultRulesFor('contacts'), adminRule({ targets: [{ module: 'contacts', fields: ['mobile'], scope: 'live' }] }), second]), []);
        // The stored rules still compile (a list saved before this check keeps working).
        assert.deepEqual(validateModuleRules('contacts', list, { strict: false }), []);
        const compiled = compileRulesDoc({ version: 2, modules: { contacts: list } });
        assert.deepEqual(compiled.fallbacks, []);
        assert.equal(compiled.modules.contacts.length, list.length);
    });

    it('keeps ids unique across the document', () => {
        const doc = defaultRulesDoc();
        doc.modules.contacts = [...defaultRulesFor('contacts'), adminRule()];
        doc.modules.referrals = [...defaultRulesFor('referrals'), adminRule({ field: 'mobile', targets: [{ module: 'referrals', fields: ['mobile'], scope: 'live' }] })];
        assert.match(messages(validateRulesDoc(doc)), /same id/);
        assert.deepEqual(validateRulesDoc({ version: 1, modules: { tickets: [] } })[0].path, ['tickets']);
    });
});

describe('compileRulesDoc', () => {
    it('falls back to the defaults per module and fills in missing modules', () => {
        const doc = { version: 1 as const, modules: { contacts: [{ id: 'broken' }] as unknown as DuplicateRule[], referrals: [...defaultRulesFor('referrals'), adminRule({ field: 'mobile', targets: [{ module: 'referrals', fields: ['mobile'], scope: 'live' }] })] } };
        const compiled = compileRulesDoc(doc);
        assert.deepEqual(compiled.fallbacks, ['contacts']);
        assert.deepEqual(compiled.modules.contacts, defaultRulesFor('contacts'));
        assert.equal(compiled.modules.referrals.length, 3);
        assert.deepEqual(compiled.modules.products, defaultRulesFor('products'));
        assert.deepEqual(compileRulesDoc(null).fallbacks, []);
    });

    it('ensureFloors puts a missing floor back and resets an altered one, keeping its name', () => {
        const without = defaultRulesFor('organizations').slice(1);
        assert.deepEqual(ensureFloors('organizations', without).map((r) => r.id), defaultRulesFor('organizations').map((r) => r.id));
        const altered = defaultRulesFor('organizations').map((r) => (r.locked ? { ...r, action: 'warn' as const, label: 'Taken' } : r));
        const fixed = ensureFloors('organizations', altered)[0];
        assert.equal(fixed.action, 'block');
        assert.equal(fixed.label, 'Taken');
    });
});

describe('upgradeRulesDoc (CRM-357)', () => {
    const v1Targets: DuplicateRule['targets'] = [{ module: 'leads', fields: ['gstNumber'], scope: 'open' }];
    /** The built-in lead GST Number rule as versions 1 to 3 stored it, under its "GSTIN" names (CRM-573). */
    const v1GstNumber = (over: Partial<DuplicateRule> = {}): DuplicateRule =>
        ({ ...defaultRulesFor('leads').find((r) => r.id === 'leads.gstNumber')!, id: 'leads.gstin', method: 'gstin', label: 'Same GSTIN', targets: v1Targets, ...over }) as unknown as DuplicateRule;
    const leadsOf = (rule: DuplicateRule) => defaultRulesFor('leads').map((r) => (r.id === 'leads.gstNumber' ? rule : r));

    it('makes the built-in lead GST Number rule compare with organizations too', () => {
        assert.deepEqual(
            DEFAULT_RULES.leads.find((r) => r.id === 'leads.gstNumber')?.targets,
            [
                { module: 'leads', fields: ['gstNumber'], scope: 'open' },
                { module: 'organizations', fields: ['gstNumber'], scope: 'live' },
            ],
        );
        assert.equal(defaultRulesDoc().version, RULES_DOC_VERSION);
    });

    it("upgrades a version 1 lead GST Number rule still on version 1's targets, keeping its name, action and switch", () => {
        const doc = { version: 1 as const, modules: { leads: leadsOf(v1GstNumber({ label: 'GST taken', action: 'block', enabled: false })) } };
        const up = upgradeRulesDoc(doc);
        assert.equal(up.version, RULES_DOC_VERSION);
        const rule = up.modules.leads!.find((r) => r.id === 'leads.gstNumber')!;
        assert.deepEqual(rule.targets.map((t) => t.module), ['leads', 'organizations']);
        assert.equal(rule.label, 'GST taken');
        assert.equal(rule.action, 'block');
        assert.equal(rule.enabled, false);
        // The rules in force compare with organizations.
        assert.deepEqual(compileRulesDoc(doc).modules.leads.find((r) => r.id === 'leads.gstNumber')!.targets.map((t) => t.module), ['leads', 'organizations']);
    });

    it('keeps targets an admin changed, and leaves version 2 lead rules and the current version alone', () => {
        const live = v1GstNumber({ targets: [{ module: 'leads', fields: ['gstNumber'], scope: 'live' }] });
        assert.deepEqual(upgradeRulesDoc({ version: 1 as const, modules: { leads: leadsOf(live) } }).modules.leads!.find((r) => r.id === 'leads.gstNumber')!.targets, live.targets);
        const v2 = { version: 2 as const, modules: { leads: leadsOf(v1GstNumber()) } };
        const renamed = { ...defaultRulesFor('leads').find((r) => r.id === 'leads.gstNumber')!, targets: v1Targets };
        assert.deepEqual(upgradeRulesDoc(v2).modules.leads, leadsOf(renamed));
        const current: DuplicateRulesDoc = { version: RULES_DOC_VERSION, modules: { leads: leadsOf(renamed) } };
        assert.equal(upgradeRulesDoc(current), current);
    });
});

describe('upgradeRulesDoc (CRM-573)', () => {
    it('renames the GSTIN rules, method and built-in label to GST Number, keeping a label an admin changed', () => {
        const stored = (id: string, label: string) => ({ ...defaultRulesFor('organizations').find((r) => r.id === 'organizations.gstNumber')!, id, method: 'gstin', label });
        const own = { ...stored('r_abcdefghij', 'Tax id clash'), builtIn: false };
        const doc = { version: 3 as const, modules: { organizations: [stored('organizations.gstin', 'Same GSTIN'), own] } } as unknown as Partial<DuplicateRulesDoc>;
        const up = upgradeRulesDoc(doc);
        assert.equal(up.version, RULES_DOC_VERSION);
        assert.deepEqual(
            up.modules!.organizations!.map((r) => [r.id, r.method, r.label]),
            [
                ['organizations.gstNumber', 'gstNumber', 'Same GST Number'],
                ['r_abcdefghij', 'gstNumber', 'Tax id clash'],
            ],
        );
        assert.equal(JSON.stringify(compileRulesDoc(doc)).includes('gstin'), false);
    });
});

describe('upgradeRulesDoc (CRM-664)', () => {
    it('drops the opportunities and sub-opportunities lists a version 4 document stored, keeping the other modules', () => {
        const invoiceRule = { id: 'opportunities.invoiceNo', label: 'Same Invoice No', field: 'invoiceNo', method: 'exact', action: 'block', locked: true };
        const doc = {
            version: 4 as const,
            modules: { products: defaultRulesFor('products'), opportunities: [invoiceRule], 'sub-opportunities': [{ ...invoiceRule, id: 'sub-opportunities.invoiceNo' }] },
        } as unknown as Partial<DuplicateRulesDoc>;
        const up = upgradeRulesDoc(doc);
        assert.equal(up.version, RULES_DOC_VERSION);
        assert.deepEqual(Object.keys(up.modules!), ['products']);
        assert.deepEqual(validateRulesDoc(up), []);
        assert.equal(JSON.stringify(compileRulesDoc(doc)).includes('invoiceNo'), false);
    });
});

describe('upgradeRulesDoc (CRM-453)', () => {
    const productsWith = (over: Partial<DuplicateRule>) => defaultRulesFor('products').map((r) => (r.id === 'products.name' ? { ...r, ...over } : r));
    const nameRule = (doc: Partial<DuplicateRulesDoc>) => doc.modules!.products!.find((r) => r.id === 'products.name')!;

    it('checks a product name on a rename by default', () => {
        assert.equal(DEFAULT_RULES.products.find((r) => r.id === 'products.name')?.onUpdate, 'whenChanged');
    });

    it("upgrades version 1 and 2 'Same product name' rules still set to never run on an edit, keeping name, action and switch", () => {
        for (const version of [1, 2] as const) {
            const doc = { version, modules: { products: productsWith({ onUpdate: 'never', label: 'Name taken', action: 'warn', enabled: false }) } };
            const rule = nameRule(upgradeRulesDoc(doc));
            assert.equal(upgradeRulesDoc(doc).version, RULES_DOC_VERSION);
            assert.equal(rule.onUpdate, 'whenChanged');
            assert.equal(rule.label, 'Name taken');
            assert.equal(rule.action, 'warn');
            assert.equal(rule.enabled, false);
        }
        const compiled = compileRulesDoc({ version: 2, modules: { products: productsWith({ onUpdate: 'never' }) } });
        assert.equal(compiled.modules.products.find((r) => r.id === 'products.name')!.onUpdate, 'whenChanged');
    });

    it("keeps an 'always' choice, and a 'never' saved on the current version", () => {
        assert.equal(nameRule(upgradeRulesDoc({ version: 2 as const, modules: { products: productsWith({ onUpdate: 'always' }) } })).onUpdate, 'always');
        const current: DuplicateRulesDoc = { version: RULES_DOC_VERSION, modules: { products: productsWith({ onUpdate: 'never' }) } };
        assert.equal(nameRule(upgradeRulesDoc(current)).onUpdate, 'never');
    });
});

describe('rulesEqualDefaults', () => {
    it('ignores labels and order, and catches action, target and extra-rule edits', () => {
        assert.equal(rulesEqualDefaults(defaultRulesFor('contacts'), 'contacts'), true);
        assert.equal(rulesEqualDefaults(defaultRulesFor('contacts').map((r) => ({ ...r, label: 'Renamed' })).reverse(), 'contacts'), true);
        assert.equal(rulesEqualDefaults(defaultRulesFor('contacts').map((r) => (r.id === 'contacts.mobile' ? { ...r, action: 'block' as const } : r)), 'contacts'), false);
        assert.equal(rulesEqualDefaults(defaultRulesFor('contacts').map((r) => (r.id === 'contacts.mobile' ? { ...r, targets: [r.targets[0]] } : r)), 'contacts'), false);
        assert.equal(rulesEqualDefaults([...defaultRulesFor('contacts'), adminRule()], 'contacts'), false);
    });
});

describe('describeRule', () => {
    it('says what a rule compares, in plain language', () => {
        assert.equal(
            describeRule(DEFAULT_RULES.leads[0], 'leads'),
            'Compares Mobile with Leads (Mobile, Other phone, open leads) and Contacts (Mobile, Office phone): same number in E.164 format',
        );
        assert.equal(describeRule(DEFAULT_RULES.organizations[0]), 'Compares Organization name with Organizations (Organization name): same text, ignoring case');
        assert.match(describeRule(DEFAULT_RULES.leads[1], 'leads'), /^Compares Email with Leads \(Email, open leads\), Contacts \(Email\) and Organizations \(Corporate emails\): /);
    });
});
