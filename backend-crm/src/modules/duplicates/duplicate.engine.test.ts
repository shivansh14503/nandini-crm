import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { canonicalizeOrgName } from '../../utils/organizationName.js';
import { defaultRulesFor, type DuplicateRule, type DupModule } from './core/rules.js';
import { DuplicateError, enforceDuplicateRules, findDuplicates, planRules, plannedLockKeys } from './duplicate.engine.js';
import { runWithDuplicatePolicy } from './duplicatePolicy.js';
import { fakeSource, fakeTx, inRequest, type FakeCandidate, type FakeTxOptions } from './testing/fakes.js';

const admin: AuthUser = { id: 1, username: 'asha', role: 'Super Admin' };
const MOBILE = '+919811234567';

const row = (module: DupModule, id: string, values: FakeCandidate['values'], extra: Partial<FakeCandidate> = {}): FakeCandidate => ({
    module,
    id,
    code: extra.code ?? null,
    name: extra.name ?? `Name ${id}`,
    organizationName: extra.organizationName ?? null,
    assignedTo: extra.assignedTo ?? 'asha',
    createdBy: extra.createdBy ?? 'asha',
    values,
    ...extra,
});

/** Runs enforce and returns the 409 it threw (fails when it didn't throw). */
async function refusal(run: () => Promise<unknown>): Promise<DuplicateError> {
    try {
        await run();
    } catch (err) {
        if (err instanceof DuplicateError) return err;
        throw err;
    }
    assert.fail('expected a DuplicateError');
}

const enforce = (module: DupModule, subject: Partial<Parameters<typeof enforceDuplicateRules>[1]>, rows: FakeCandidate[], options: { rules?: DuplicateRule[]; shown?: string[]; user?: AuthUser; records?: FakeTxOptions['records'] } = {}) => {
    const { tx, locks } = fakeTx({ shown: options.shown, users: [{ username: 'asha', fullName: 'Asha K' }], records: options.records });
    const { source, requests } = fakeSource(rows);
    const run = () =>
        enforceDuplicateRules(tx, { module, trigger: 'create', ...subject } as Parameters<typeof enforceDuplicateRules>[1], options.user ?? admin, {
            rules: options.rules ?? defaultRulesFor(module),
            source,
        });
    return { run, locks, requests };
};

describe('duplicate rules engine: default rules keep messages and mark the field', () => {
    afterEach(() => setSnapshotForTests(null));

    it('contact mobile (code shown only with a Document Series)', async () => {
        const rows = [row('contacts', 'c1', { mobile: MOBILE }, { code: 'CON-12', name: 'Ravi Kumar' })];
        const shown = await refusal(enforce('contacts', { values: { mobile: MOBILE } }, rows, { shown: ['contact'] }).run);
        assert.equal(shown.code, 'DUPLICATE_WARNING');
        assert.equal(shown.message, `A contact with mobile ${MOBILE} already exists (CON-12 · Ravi Kumar).`);
        assert.deepEqual(shown.errors, [{ message: shown.message, path: ['mobile'] }]);
        assert.equal(shown.duplicates?.matches[0].code, 'CON-12');
        assert.equal(shown.duplicates?.matches[0].ownerName, 'Asha K');
        const hidden = await refusal(enforce('contacts', { values: { mobile: MOBILE } }, rows).run);
        assert.equal(hidden.message, `A contact with mobile ${MOBILE} already exists (Ravi Kumar).`);
        assert.equal(hidden.duplicates?.matches[0].code, null);
    });

    it('referral mobile, partner name (live and deleted), product name', async () => {
        const referral = await refusal(enforce('referrals', { values: { mobile: MOBILE } }, [row('referrals', 'r1', { mobile: MOBILE }, { name: 'Neha' })]).run);
        assert.equal(referral.message, `A referral with mobile ${MOBILE} already exists (Neha).`);
        assert.deepEqual(referral.errors?.[0].path, ['mobile']);

        const live = await refusal(enforce('partnerCompanies', { values: { partnerName: 'Acme Partners' } }, [row('partnerCompanies', 'p1', { partnerName: 'ACME PARTNERS' })]).run);
        assert.equal(live.code, 'DUPLICATE_RECORD');
        assert.equal(live.message, 'A partner company named "Acme Partners" already exists.');
        const deleted = await refusal(enforce('partnerCompanies', { values: { partnerName: 'Acme Partners' } }, [row('partnerCompanies', 'p1', { partnerName: 'Acme Partners' }, { isDeleted: true })]).run);
        assert.equal(deleted.message, 'A deleted partner company is still named "Acme Partners". Choose a different name.');
        assert.equal(deleted.duplicates?.matches[0].deleted, true);

        const product = await refusal(enforce('products', { values: { productName: 'Tally Prime' } }, [row('products', 'x1', { productName: 'Tally Prime' }, { code: 'PRD-3' })], { shown: ['product'] }).run);
        assert.equal(product.message, 'A product named "Tally Prime" already exists (PRD-3).');
        assert.deepEqual(product.errors?.[0].path, ['productName']);
    });

    it('organization name (exact, trade name, canonical), GSTIN and PAN', async () => {
        const exact = await refusal(enforce('organizations', { values: { organizationName: 'ABC PVT LTD' } }, [row('organizations', 'o1', { organizationName: 'ABC PVT LTD' }, { name: 'ABC PVT LTD' })]).run);
        assert.equal(exact.code, 'DUPLICATE_RECORD');
        assert.equal(exact.message, 'An organization named "ABC PVT LTD" already exists.');
        // The legal-name floor and the company-name rule match the same record once, under the stronger (first) rule.
        assert.equal(exact.duplicates?.matches.length, 1);
        assert.equal(exact.duplicates?.matches[0].ruleId, 'organizations.legalName');

        const canonicalKey = canonicalizeOrgName('ABC Private Limited');
        const canonical = await refusal(enforce('organizations', { values: { organizationName: 'ABC Private Limited' } }, [row('organizations', 'o1', { organizationName: canonicalKey }, { name: 'ABC PVT LTD' })]).run);
        assert.equal(canonical.message, 'This matches existing organization "ABC PVT LTD" with a different legal format.');
        assert.deepEqual(canonical.errors?.[0].path, ['organizationName']);

        const trade = await refusal(enforce('organizations', { values: { organizationName: 'ACME' } }, [row('organizations', 'o2', { tradeName: 'ACME' }, { name: 'ACME TRADERS PVT LTD' })]).run);
        assert.equal(trade.message, '"ACME" is already the trade name of organization "ACME TRADERS PVT LTD".');

        const gstPan = await refusal(
            enforce('organizations', { values: { organizationName: 'NEW CO', gstNumber: '27AAPFU0939F1ZV', panNumber: 'AAPFU0939F' } }, [
                row('organizations', 'o3', { gstNumber: '27AAPFU0939F1ZV', panNumber: 'AAPFU0939F' }, { name: 'ACME' }),
            ]).run,
        );
        assert.equal(gstPan.code, 'DUPLICATE_WARNING');
        assert.deepEqual(gstPan.errors, [
            { message: 'GSTIN 27AAPFU0939F1ZV is already registered to ACME.', path: ['gstNumber'] },
            { message: 'PAN AAPFU0939F is already registered to organization "ACME".', path: ['panNumber'] },
        ]);
        assert.equal(gstPan.message, gstPan.errors?.[0].message);
    });

    it('lead GSTIN among open leads, and partner tax IDs', async () => {
        const rows = [row('leads', 'l1', { gstNumber: '27AAPFU0939F1ZV' }, { code: 'LD-4', name: 'Ravi', organizationName: 'ACME' })];
        const lead = await refusal(enforce('leads', { values: { gstNumber: '27aapfu0939f1zv' } }, rows, { shown: ['lead'] }).run);
        assert.equal(lead.message, 'GSTIN 27AAPFU0939F1ZV is already registered to lead LD-4 (ACME).');
        // Converted leads aren't open.
        await enforce('leads', { values: { gstNumber: '27AAPFU0939F1ZV' } }, [{ ...rows[0], status: 'Converted' }]).run();

        const partner = await refusal(enforce('partnerCompanies', { values: { partnerName: 'New', panNumber: 'AAPFU0939F' } }, [row('partnerCompanies', 'p1', { panNumber: 'AAPFU0939F' }, { name: 'Acme' })]).run);
        assert.equal(partner.message, 'PAN AAPFU0939F is already registered to partner company "Acme".');
    });

    it('new rules say which record holds the value', async () => {
        const err = await refusal(enforce('contacts', { values: { mobile: MOBILE } }, [row('leads', 'l1', { mobile: MOBILE }, { code: 'LD-4', name: 'Ravi' })], { shown: ['lead'] }).run);
        assert.equal(err.message, `Mobile ${MOBILE} is already on lead LD-4 · Ravi.`);
    });
});

describe('duplicate rules engine: planning', () => {
    const rule = (onUpdate: DuplicateRule['onUpdate']): DuplicateRule => ({ ...defaultRulesFor('contacts')[1], onUpdate });
    const values = { emailAddress: ['b@x.in', 'A@X.in'] };
    const previous = { emailAddress: [{ email: 'a@x.in' }, { email: 'B@x.in' }] };
    const plan = (r: DuplicateRule, trigger: 'create' | 'update' | 'restore', v = values, updateMode: 'rules' | 'changedOnly' = 'rules') =>
        planRules([r], { trigger, recordId: trigger === 'create' ? undefined : 'c1' }, { updateMode }, v, previous).map((p) => p.values.map((x) => x.key));

    it('compares normalised keys on update: case-only edits and re-ordered emails are no change; an added email is', () => {
        assert.deepEqual(plan(rule('whenChanged'), 'update'), []);
        assert.deepEqual(plan(rule('whenChanged'), 'update', { emailAddress: [...values.emailAddress, 'c@x.in'] }), [['c@x.in']]);
    });

    it('runs always on every save (only changed values under changedOnly), never not on edit, restore always', () => {
        assert.deepEqual(plan(rule('always'), 'update'), [['b@x.in', 'a@x.in']]);
        assert.deepEqual(plan(rule('always'), 'update', values, 'changedOnly'), []);
        assert.deepEqual(plan(rule('never'), 'update'), []);
        assert.deepEqual(plan(rule('never'), 'restore'), [['b@x.in', 'a@x.in']]);
        assert.deepEqual(plan(rule('never'), 'create'), [['b@x.in', 'a@x.in']]);
        assert.deepEqual(plan({ ...rule('always'), enabled: false }, 'create'), []);
        assert.deepEqual(plan({ ...rule('always'), action: 'allow' }, 'create'), []);
    });

    it('locks block and warn values (never fuzzy), sorted, in one round trip', async () => {
        const fuzzy: DuplicateRule = { id: 'r_fuzzyname0', label: 'Similar name', enabled: true, field: 'name', method: 'fuzzyName', targets: [{ module: 'contacts', fields: ['name'], scope: 'live' }], action: 'warn', onUpdate: 'whenChanged', builtIn: false };
        const allow: DuplicateRule = { ...fuzzy, id: 'r_officeallo', field: 'officePhone', method: 'phone', targets: [{ module: 'contacts', fields: ['officePhone'], scope: 'live' }], action: 'allow' };
        const rules = [...defaultRulesFor('contacts'), fuzzy, allow];
        const { run, locks } = enforce('contacts', { values: { mobile: MOBILE, emailAddress: ['Z@x.in', 'a@x.in'], name: 'Ravi', officePhone: '+919800000000' } }, [], { rules });
        assert.deepEqual(await run(), { acknowledged: [] });
        assert.deepEqual(locks, [[`crm:dup:email:a@x.in`, `crm:dup:email:z@x.in`, `crm:dup:phone:${MOBILE}`]]);
        assert.deepEqual(plannedLockKeys(planRules(rules, { trigger: 'create' }, { updateMode: 'rules' }, { name: 'Ravi' }, undefined)), []);
    });
});

describe('duplicate rules engine: matches, redaction and acknowledgement', () => {
    afterEach(() => setSnapshotForTests(null));

    it('never reports the excluded records (the lead being converted)', async () => {
        const rows = [row('leads', 'l1', { mobile: MOBILE })];
        await runWithDuplicatePolicy({ exclude: [{ module: 'leads', id: 'l1' }] }, () => enforce('contacts', { values: { mobile: MOBILE } }, rows).run());
        await refusal(enforce('contacts', { values: { mobile: MOBILE } }, rows).run);
    });

    it("redacts a match the user can't open: no id, code, name, organization or owner", async () => {
        setSnapshotForTests([{ name: 'Rep', adminPanel: false, permissions: { contacts: { view: 'own', create: 'all', edit: 'own' } } }]);
        const rep: AuthUser = { id: 2, username: 'palak', role: 'Rep' };
        const rows = [row('contacts', 'c1', { mobile: MOBILE }, { code: 'CON-12', name: 'Ravi', organizationName: 'ACME', assignedTo: 'asha', createdBy: 'asha' })];
        const err = await refusal(enforce('contacts', { values: { mobile: MOBILE } }, rows, { user: rep, shown: ['contact'] }).run);
        const match = err.duplicates!.matches[0];
        assert.equal(match.visible, false);
        for (const key of ['id', 'code', 'name', 'organizationName', 'ownerName', 'deleted', 'score'] as const) assert.equal(key in match, false, key);
        assert.equal(err.message, `Mobile ${MOBILE} is already on a contact you can't open.`);
        assert.ok(!JSON.stringify(err.duplicates).includes('Ravi') && !JSON.stringify(err.duplicates).includes('CON-12'));
    });

    it("keeps no id or number of an acknowledged match the user can't open on the audit record", async () => {
        setSnapshotForTests([{ name: 'Rep', adminPanel: false, permissions: { contacts: { view: 'all', create: 'all', edit: 'all' }, leads: { view: 'own', create: 'all', edit: 'own' } } }]);
        const rep: AuthUser = { id: 2, username: 'palak', role: 'Rep' };
        const rows = [row('leads', 'l1', { mobile: MOBILE }, { code: 'LD-4', assignedTo: 'nupur', createdBy: 'nupur' })];
        const first = await refusal(enforce('contacts', { values: { mobile: MOBILE } }, rows, { user: rep, shown: ['lead'] }).run);
        assert.equal(first.duplicates?.matches[0].visible, false);
        const result = await inRequest({ 'X-Duplicate-Ack': first.duplicates!.ackToken! }, () =>
            enforce('contacts', { values: { mobile: MOBILE } }, rows, { user: rep, shown: ['lead'] }).run(),
        );
        assert.deepEqual(result.acknowledged, [{ ruleId: 'contacts.mobile', module: 'leads', id: null, code: null, visible: false, field: 'mobile', value: MOBILE }]);
    });

    it('answers DUPLICATE_RECORD with the warn matches listed and no token when anything blocks', async () => {
        const rows = [row('organizations', 'o1', { organizationName: 'ACME', gstNumber: '27AAPFU0939F1ZV' }, { name: 'ACME' })];
        const err = await refusal(enforce('organizations', { values: { organizationName: 'ACME', gstNumber: '27AAPFU0939F1ZV' } }, rows).run);
        assert.equal(err.code, 'DUPLICATE_RECORD');
        assert.equal(err.statusCode, 409);
        assert.equal(err.duplicates?.ackToken, null);
        assert.equal(err.duplicates?.expiresAt, null);
        assert.deepEqual(err.duplicates?.matches.map((m) => [m.ruleId, m.action]), [['organizations.legalName', 'block'], ['organizations.gstin', 'warn']]);
        assert.deepEqual(err.errors?.map((e) => e.path[0]), ['organizationName', 'gstNumber']);
    });

    it('lets a resubmit with the token through and returns the acknowledged matches for the audit entry', async () => {
        const rows = [row('contacts', 'c1', { mobile: MOBILE }, { code: 'CON-12' }), row('leads', 'l1', { mobile: MOBILE }, { code: 'LD-4' })];
        const first = await refusal(enforce('contacts', { values: { mobile: MOBILE } }, rows, { shown: ['contact'] }).run);
        const token = first.duplicates!.ackToken!;
        assert.ok(token);
        const result = await inRequest({ 'X-Duplicate-Ack': token }, () => enforce('contacts', { values: { mobile: MOBILE } }, rows, { shown: ['contact'] }).run());
        assert.deepEqual(result.acknowledged, [
            { ruleId: 'contacts.mobile', module: 'contacts', id: 'c1', code: 'CON-12', visible: true, field: 'mobile', value: MOBILE },
            { ruleId: 'contacts.mobile', module: 'leads', id: 'l1', code: null, visible: true, field: 'mobile', value: MOBILE },
        ]);
        // A new match isn't covered: warned again.
        const more = [...rows, row('contacts', 'c2', { mobile: MOBILE })];
        const again = await inRequest({ 'X-Duplicate-Ack': token }, () => refusal(enforce('contacts', { values: { mobile: MOBILE } }, more).run));
        assert.equal(again.code, 'DUPLICATE_WARNING');
        // Contacts come first (the rule's target order), so c2 sits between c1 and the lead.
        assert.deepEqual(again.duplicates?.matches.map((m) => [m.id, m.acknowledged]), [['c1', true], ['c2', false], ['l1', true]]);
        // The token is for this user, module and record only.
        await inRequest({ 'X-Duplicate-Ack': token }, () => refusal(enforce('contacts', { trigger: 'update', recordId: 'c9', values: { mobile: MOBILE } }, rows).run));
        // A channel that accepts warn matches (seed, an intake "create anyway") needs no token.
        const accepted = await runWithDuplicatePolicy({ onWarn: 'accept' }, () => enforce('contacts', { values: { mobile: MOBILE } }, rows).run());
        assert.equal(accepted.acknowledged.length, 2);
    });

    it('keeps 6 matches per rule in a stable order; lists 5; the token covers the 6th', async () => {
        const rows = Array.from({ length: 8 }, (_, i) => row(i < 4 ? 'contacts' : 'leads', `x${i}`, { mobile: MOBILE }));
        const err = await refusal(enforce('contacts', { values: { mobile: MOBILE } }, rows).run);
        assert.deepEqual(err.duplicates?.matches.map((m) => m.id), ['x0', 'x1', 'x2', 'x3', 'x4']);
        assert.equal(err.duplicates?.moreCount, 1);
        const again = await refusal(enforce('contacts', { values: { mobile: MOBILE } }, rows).run);
        assert.deepEqual(again.duplicates?.matches.map((m) => m.ref), err.duplicates?.matches.map((m) => m.ref));
        const result = await inRequest({ 'X-Duplicate-Ack': err.duplicates!.ackToken! }, () => enforce('contacts', { values: { mobile: MOBILE } }, rows).run());
        assert.deepEqual(result.acknowledged.map((a) => a.id), ['x0', 'x1', 'x2', 'x3', 'x4', 'x5']);
    });

    it('legacyImport: the exact mobile holder refuses the row even when 6 older office-phone matches fill the cap', async () => {
        const rows = [...Array.from({ length: 6 }, (_, i) => row('contacts', `o${i}`, { officePhone: MOBILE })), row('contacts', 'm1', { mobile: MOBILE })];
        const { run, requests } = enforce('contacts', { values: { mobile: MOBILE } }, rows);
        const err = await runWithDuplicatePolicy({ onWarn: 'legacyImport' }, () => refusal(run));
        assert.equal(err.code, 'DUPLICATE_RECORD');
        // The row's error names the exact holder (the listed matches stop at 5 per rule).
        assert.equal(err.message, `A contact with mobile ${MOBILE} already exists (Name m1).`);
        assert.deepEqual(err.errors?.map((e) => e.path[0]), ['mobile']);
        // The refusal lookup asked only for the exact mobile column, outside the cap.
        assert.ok(requests.some((r) => r.exactOnly && r.limit === 1 && r.target.module === 'contacts' && r.target.fields.join() === 'mobile'));
        // Office-phone matches alone still pass an import row.
        const passes = await runWithDuplicatePolicy({ onWarn: 'legacyImport' }, () => enforce('contacts', { values: { mobile: MOBILE } }, rows.slice(0, 6)).run());
        assert.deepEqual(passes, { acknowledged: [] });
    });

    it('reports a record matched by two rules on one field once, under the stronger action', async () => {
        const lowered = defaultRulesFor('organizations').map((r) => (r.id === 'organizations.name' ? { ...r, action: 'warn' as const } : r));
        // Reordered so the warn rule runs first: the floor's block still wins.
        const rules = [lowered[1], lowered[0], ...lowered.slice(2)];
        const err = await refusal(enforce('organizations', { values: { organizationName: 'ACME' } }, [row('organizations', 'o1', { organizationName: 'ACME' }, { name: 'ACME' })], { rules }).run);
        assert.deepEqual(err.duplicates?.matches.map((m) => [m.ruleId, m.action]), [['organizations.legalName', 'block']]);
    });

    it('on restore checks the stored values and never reports a Converted lead its own contact and organization', async () => {
        const records = { lead: { l1: { mobile: MOBILE, otherPhone: null, gstNumber: null, organizationName: 'ACME', name: 'Ravi', assignedTo: 'asha', createdBy: 'asha', isDeleted: true, convertedContactId: 'c1', convertedOrganizationId: 'o1', emailAddress: [{ email: 'ravi@acme.in' }] } } };
        const rows = [row('contacts', 'c1', { mobile: MOBILE, emailAddress: ['ravi@acme.in'] }), row('organizations', 'o1', { corporateEmails: ['ravi@acme.in'] })];
        assert.deepEqual(await enforce('leads', { trigger: 'restore', recordId: 'l1' }, rows, { records }).run(), { acknowledged: [] });
        const other = [...rows, row('contacts', 'c2', { mobile: MOBILE })];
        const err = await refusal(enforce('leads', { trigger: 'restore', recordId: 'l1' }, other, { records }).run);
        assert.deepEqual(err.duplicates?.matches.map((m) => m.id), ['c2']);
    });

    it('a check while editing compares with the stored values, so legacy twins are not reported', async () => {
        const records = { contact: { c1: { mobile: MOBILE, officePhone: null, name: 'Ravi', assignedTo: 'asha', createdBy: 'asha', isDeleted: false, emailAddress: [] } } };
        const { tx } = fakeTx({ records });
        const { source } = fakeSource([row('contacts', 'c2', { mobile: MOBILE })]);
        const rules = defaultRulesFor('contacts');
        assert.deepEqual(await findDuplicates(tx, { module: 'contacts', trigger: 'check', recordId: 'c1', values: { mobile: MOBILE } }, admin, { rules, source }), []);
        const created = await findDuplicates(tx, { module: 'contacts', trigger: 'check', values: { mobile: MOBILE } }, admin, { rules, source });
        assert.deepEqual(created.map((h) => h.target.id), ['c2']);
    });
});
