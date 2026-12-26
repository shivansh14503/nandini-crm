import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { clockAt, type Configs } from '../dashboards/screens/screen.context.js';
import { DEFAULT_CATEGORIES, FOLLOWUP_TYPE_CATEGORY_KEY } from '../form-configs/formConfig.defaults.js';
import { BUILT_IN_FORM_CONFIGS } from '../reports/report.testing.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { dealTitle, firstLine, projectTitle } from './customer360.names.js';
import { contactsOf, type FoundContact } from './customer360.people.js';
import { followupTypes, unreachedResponses } from './customer360.scope.js';
import type { FoundTalk } from './customer360.talk.js';
import { inOrder, kindOf, type Stub } from './customer360.timeline.js';

/** The forms and dropdowns of a CRM nobody customized. */
const configs = { ...BUILT_IN_FORM_CONFIGS, categories: DEFAULT_CATEGORIES.map((category) => ({ ...category, options: category.options.map((option) => (typeof option === 'string' ? { value: option } : option)) })) } as unknown as Configs;
const types = followupTypes(configs);

describe('what a Followup Type is', () => {
    it('goes by its icon, not its name', () => {
        const options = [{ value: 'On site', meta: { icon: 'visit' } }, { value: 'Mail', meta: { icon: 'email' } }, { value: 'Other', meta: null }];
        const { talks, visits, iconOf } = followupTypes({ ...configs, categories: [{ key: FOLLOWUP_TYPE_CATEGORY_KEY, options }] } as unknown as Configs);
        assert.deepEqual([talks, visits, iconOf(' on site '), iconOf('gone'), iconOf(null)], [['On site', 'Other'], ['On site'], 'visit', null, null]);
    });

    it('is a talk or not, of the built-in ones', () => {
        assert.deepEqual(types.talks, ['Call', 'Meeting', 'Demo / Presentation', 'WhatsApp', 'Site Visit']);
        assert.deepEqual(types.visits, ['Site Visit']);
    });

    it('knows the Customer Responses that say nobody was reached', () => {
        assert.deepEqual(unreachedResponses(configs), ['No Response', 'Not Reachable']);
    });
});

const stub = (over: Partial<Stub> = {}): Stub => ({ event: 'email', module: 'contacts', id: 'P1', ref: 'E1', source: 'logged', at: new Date('2026-12-23T07:45:00Z'), allDay: false, about: 'Final price', ...over });

describe('the pill of an event', () => {
    const kind = (event: Stub['event'], about: string | null = null) => kindOf({ event, about }, types);

    it('is by what happened', () => {
        assert.deepEqual((['email', 'ticket_opened', 'ticket_late', 'ticket_closed', 'project_version', 'project_closed', 'deal_opened', 'deal_won', 'quoted', 'contract'] as const).map((event) => kind(event)), ['email', 'ticket', 'ticket', 'ticket', 'project', 'project', 'deal', 'deal', 'deal', 'deal']);
        assert.equal(kind('added'), null);
    });

    it('of an activity is by its type', () => {
        assert.deepEqual([kind('activity', 'Call'), kind('activity', 'Email'), kind('activity', 'Task'), kind('activity')], ['talk', 'email', null, null]);
    });
});

describe('the events in order', () => {
    it('are the latest first', () => {
        const at = (day: string) => new Date(`2026-12-${day}T07:45:00Z`);
        const found = [stub({ ref: 'a', source: null, at: at('20') }), stub({ ref: 'c', source: null, at: at('22') }), stub({ ref: 'b', source: null, at: at('22') })];
        assert.deepEqual(inOrder(found).map(({ ref }) => ref), ['b', 'c', 'a']);
    });

    it('have an email once, though it was logged for several records', () => {
        assert.equal(inOrder([stub(), stub({ module: 'opportunities', id: 'O1' })]).length, 1);
    });

    it('have an email once that was sent from the CRM and found again in the mailbox', () => {
        const sent = stub({ ref: 'S1', source: 'sent', about: 'final price ' });
        const minutes = (count: number) => new Date(stub().at.getTime() + count * 60_000);
        assert.deepEqual(inOrder([sent, stub({ at: minutes(3) })]).map(({ ref }) => ref), ['S1']);
        assert.equal(inOrder([sent, stub({ at: minutes(11) })]).length, 2);
        assert.equal(inOrder([sent, stub({ about: 'Another' })]).length, 2);
    });
});

describe('what a record is called', () => {
    it('is its first two products, else its product categories', () => {
        const lines = (...names: string[]) => names.map((productName) => ({ productName }));
        assert.equal(dealTitle({ lineItems: lines('Payroll', 'Payroll ', 'TSS'), productCategoryJson: null }), 'Payroll and TSS');
        assert.equal(dealTitle({ lineItems: lines('Payroll', 'TSS', 'Cloud'), productCategoryJson: null }), 'Payroll, TSS and more');
        assert.equal(dealTitle({ lineItems: [], productCategoryJson: '["AMC","Services"]' }), 'AMC and Services');
        assert.equal(dealTitle({ lineItems: [], productCategoryJson: null }), null);
    });

    it('is the first line that says something', () => {
        assert.equal(firstLine('\n  \r\n Wants   cloud \nfor 8 users', 50), 'Wants cloud');
        assert.equal(firstLine('Wants cloud', 6), 'Wants…');
        assert.equal(firstLine(' \n ', 50), null);
        assert.equal(projectTitle({ requirements: [] }), null);
        assert.equal(projectTitle({ requirements: [{ text: 'Payroll slip in Hindi' }] }), 'Payroll slip in Hindi');
    });
});

describe('the people', () => {
    beforeEach(() => setSnapshotForTests([{ name: 'Own', adminPanel: false, permissions: { contacts: { view: 'all', edit: 'own' } } }]));
    afterEach(() => setSnapshotForTests(null));

    const contact = (over: Partial<FoundContact> = {}): FoundContact => ({ id: 'P1', name: 'Kiran', designation: ' ', isPrimaryContact: false, leftJob: 'No', doNotCall: false, mobile: '9876543210', assignedTo: 'asha', createdBy: 'asha', emailAddress: [{ isOptedOut: false }], ...over });
    const viewer = { user: { id: 1, username: 'asha', role: 'Own' } as AuthUser, clock: clockAt(new Date('2026-12-26T06:30:00Z')) };
    const nobody = { ownerOf: () => null };
    const list = (found: FoundContact[], talks: ReadonlyMap<string, FoundTalk> = new Map()) => contactsOf(found, talks, nobody, viewer);

    it('are the main one, then whom we talked with last, then who left', () => {
        const talk = (contactId: string, at: string): [string, FoundTalk] => [contactId, { organizationId: 'G1', contactId, module: 'activities', id: 'A1', at: new Date(at), owner: null }];
        const found = [contact({ id: 'never' }), contact({ id: 'left', leftJob: 'Yes', isPrimaryContact: true }), contact({ id: 'lately' }), contact({ id: 'before' }), contact({ id: 'main', isPrimaryContact: true })];
        const rows = list(found, new Map([talk('before', '2026-12-01T06:30:00Z'), talk('lately', '2026-12-24T20:30:00Z')]));
        assert.deepEqual(rows.map(({ id }) => id), ['main', 'lately', 'before', 'never', 'left']);
        assert.equal(rows[1].talk?.day, '2026-12-25');
        assert.deepEqual([rows[4].left, rows[4].main, rows[4].phone, rows[4].canEmail], [true, false, null, false]);
    });

    it('have a number only when they may be called', () => {
        assert.deepEqual(list([contact(), contact({ doNotCall: true }), contact({ mobile: ' ' })]).map(({ phone }) => phone), ['9876543210', null, null]);
    });

    it('can be written to only on an address they allow, by who may edit them', () => {
        const [open, optedOut, other] = [contact(), contact({ emailAddress: [{ isOptedOut: true }] }), contact({ assignedTo: 'ravi', createdBy: 'ravi' })];
        assert.deepEqual(list([open, optedOut, other]).map(({ canEmail }) => canEmail), [true, false, false]);
    });
});
