/**
 * Picker autofill (CRM-568, .claude/rules/picker-autofill.md): what a picked record fills into a form goes away again
 * when the pick does. Runs the frontend's framework-free tracker (frontend-crm/src/utils/pickerAutofill.ts) on a fake
 * form that, like `usePickerAutofill`'s watch, reports every change back to it, and checks that every form picker that
 * fills fields uses the shared tracker.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

const FRONTEND_SRC = path.resolve(import.meta.dirname, '../../../frontend-crm/src');
const CORE = path.join(FRONTEND_SRC, 'utils/pickerAutofill.ts');
const skip = existsSync(CORE) ? false : `frontend-crm/src/utils/pickerAutofill.ts not found at ${CORE}`;

type Values = Partial<Record<string, string | null | undefined>>;
interface Options {
    onlyIfEmpty?: boolean;
    restore?: boolean;
}
interface Fill {
    readonly current: boolean;
    fill(values: Values, options?: Options): void;
}
/** The tracker's API, as the frontend declares it (the class is loaded at run time). */
interface Tracker {
    addLinks(links: Record<string, string>): void;
    pick(source: string, values: Values, options?: Options): Fill;
    fillPicked(source: string, values: Values, options?: Options): Fill | null;
    adopt(source: string, fields: readonly string[] | Values): Fill | null;
    release(source: string): string[];
    fieldChanged(field: string): void;
    formReset(): void;
    forget(source: string): void;
    filledBy(field: string): string | undefined;
}
type TrackerClass = new (form: { get(field: string): unknown; set(field: string, value: string, change: 'fill' | 'takeBack'): void }) => Tracker;

const loadTracker = async (): Promise<TrackerClass> =>
    ((await import(pathToFileURL(CORE).href)) as { PickerAutofill: TrackerClass }).PickerAutofill;

/** A form whose every change (the user's or the tracker's) is reported to the tracker, as the RHF watch does. */
async function makeForm(initial: Record<string, string> = {}, links: Record<string, string> = {}) {
    const PickerAutofill = await loadTracker();
    const values: Record<string, string> = { ...initial };
    const writes: { field: string; value: string; change: 'fill' | 'takeBack' }[] = [];
    let tracker: Tracker;
    tracker = new PickerAutofill({
        get: (field) => values[field] ?? '',
        set: (field, value, change) => {
            values[field] = value;
            writes.push({ field, value, change });
            tracker.fieldChanged(field);
        },
    });
    tracker.addLinks(links);
    /** The user typing (or clearing with ×) a field. */
    const type = (field: string, value: string) => {
        values[field] = value;
        tracker.fieldChanged(field);
    };
    /** The user picking a record in a picker: its text is set first, then the pick fills the rest. */
    const pick = (source: string, label: string, fills: Values, options?: Options) => {
        type(source, label);
        return tracker.pick(source, fills, options);
    };
    return { values, writes, tracker, type, pick };
}

describe('picker autofill (CRM-568)', { skip }, () => {
    it('clearing the picker empties what the pick filled', async () => {
        const f = await makeForm();
        f.pick('contact', 'Asha Rao', { contactNumber: '9876543210', contactEmail: 'asha@acme.test' });
        assert.equal(f.values.contactNumber, '9876543210');
        assert.equal(f.tracker.filledBy('contactEmail'), 'contact');
        f.type('contact', '');
        assert.equal(f.values.contactNumber, '');
        assert.equal(f.values.contactEmail, '');
        assert.ok(f.writes.filter((w) => w.value === '').every((w) => w.change === 'takeBack'));
    });

    it('a value the user edited after the pick stays', async () => {
        const f = await makeForm();
        f.pick('contact', 'Asha Rao', { contactNumber: '9876543210', contactEmail: 'asha@acme.test' });
        f.type('contactNumber', '9000000000');
        f.type('contact', '');
        assert.equal(f.values.contactNumber, '9000000000', 'the edited number stays');
        assert.equal(f.values.contactEmail, '', 'the untouched email goes');
    });

    it('typing over the picker (it no longer names the record) takes the fills back; case and spaces do not', async () => {
        const f = await makeForm();
        f.pick('contact', 'Asha Rao', { contactNumber: '9876543210' });
        f.type('contact', ' asha rao ');
        assert.equal(f.values.contactNumber, '9876543210', 'same name, other case: still the pick');
        f.type('contact', 'Asha R');
        assert.equal(f.values.contactNumber, '');
    });

    it('picking another record replaces the fills and takes back what it has no value for', async () => {
        const f = await makeForm();
        f.pick('contact', 'Asha Rao', { contactNumber: '9876543210', contactEmail: 'asha@acme.test' });
        f.pick('contact', 'Ravi Kumar', { contactNumber: '9123456780', contactEmail: '' });
        assert.equal(f.values.contactNumber, '9123456780');
        assert.equal(f.values.contactEmail, '', 'Ravi has no email: Asha\'s goes');
        f.type('contact', '');
        assert.equal(f.values.contactNumber, '');
    });

    it('a pick without a value keeps what the user typed there', async () => {
        const f = await makeForm();
        f.type('contactEmail', 'typed@acme.test');
        f.pick('contact', 'Ravi Kumar', { contactNumber: '9123456780', contactEmail: '' });
        assert.equal(f.values.contactEmail, 'typed@acme.test');
        f.type('contact', '');
        assert.equal(f.values.contactEmail, 'typed@acme.test');
    });

    it('onlyIfEmpty leaves the user\'s value alone and never takes it back', async () => {
        const f = await makeForm({ invoiceNo: 'INV-7' });
        f.pick('opportunity', 'OPP-1', { invoiceNo: 'INV-1', invoiceDate: '2026-12-01' }, { onlyIfEmpty: true });
        assert.equal(f.values.invoiceNo, 'INV-7');
        assert.equal(f.values.invoiceDate, '2026-12-01');
        f.type('opportunity', '');
        assert.equal(f.values.invoiceNo, 'INV-7');
        assert.equal(f.values.invoiceDate, '');
    });

    it('onlyIfEmpty still replaces a value this picker filled before', async () => {
        const f = await makeForm();
        f.pick('opportunity', 'OPP-1', { invoiceNo: 'INV-1' }, { onlyIfEmpty: true });
        f.pick('opportunity', 'OPP-2', { invoiceNo: 'INV-2' }, { onlyIfEmpty: true });
        assert.equal(f.values.invoiceNo, 'INV-2');
    });

    it('restore puts back the value the field had before the pick (a starting Ticket Priority)', async () => {
        const f = await makeForm({ ticketPriority: 'Medium' });
        f.pick('natureOfCall', 'Server down', { ticketPriority: 'High' }, { restore: true });
        assert.equal(f.values.ticketPriority, 'High');
        f.pick('natureOfCall', 'Printer jam', { ticketPriority: 'Low' }, { restore: true });
        assert.equal(f.values.ticketPriority, 'Low');
        f.type('natureOfCall', '');
        assert.equal(f.values.ticketPriority, 'Medium', 'back to the starting value, not the first pick\'s');
    });

    it('values that arrive after the pick is gone are dropped', async () => {
        const f = await makeForm();
        const picked = f.pick('opportunity', 'OPP-1', {});
        f.pick('opportunity', 'OPP-2', {});
        assert.equal(picked.current, false);
        picked.fill({ serialNo: 'SER-1' });
        assert.equal(f.values.serialNo, undefined);
        const second = f.tracker.fillPicked('opportunity', { serialNo: 'SER-2' });
        assert.ok(second?.current);
        assert.equal(f.values.serialNo, 'SER-2');
        f.type('opportunity', '');
        assert.equal(f.values.serialNo, '');
        assert.equal(f.tracker.fillPicked('opportunity', { serialNo: 'SER-3' }), null, 'nothing picked any more');
    });

    it('a cascade goes back step by step: contact → organization → address', async () => {
        const f = await makeForm();
        f.pick('contact', 'Asha Rao', { contactNumber: '9876543210', organizationName: 'Acme Ltd' });
        // The organization the contact filled is itself a picker whose pick fills the address.
        f.tracker.pick('organizationName', { billingCity: 'Pune', billingState: 'Maharashtra' });
        assert.equal(f.values.billingCity, 'Pune');
        f.type('contact', '');
        assert.deepEqual(
            [f.values.contactNumber, f.values.organizationName, f.values.billingCity, f.values.billingState],
            ['', '', '', '']
        );
    });

    it('a value the user had already, equal to the record\'s, is not taken back', async () => {
        const f = await makeForm({ contactEmail: 'asha@acme.test' });
        f.pick('contact', 'Asha Rao', { contactEmail: 'asha@acme.test' });
        assert.equal(f.tracker.filledBy('contactEmail'), undefined);
        f.type('contact', '');
        assert.equal(f.values.contactEmail, 'asha@acme.test');
    });

    it('two picks that filled the same value: it stays until both are gone', async () => {
        const f = await makeForm();
        f.pick('relatedTo', 'OPP-1', { organizationName: 'Acme Ltd' });
        f.pick('contact', 'Asha Rao', { organizationName: 'Acme Ltd' });
        f.type('relatedTo', '');
        assert.equal(f.values.organizationName, 'Acme Ltd', 'the contact still holds it');
        f.type('contact', '');
        assert.equal(f.values.organizationName, '');
    });

    it('a later pick that overwrites a field takes it over from the earlier one', async () => {
        const f = await makeForm();
        f.pick('relatedTo', 'OPP-1', { organizationName: 'Acme Ltd' });
        f.pick('contact', 'Ravi Kumar', { organizationName: 'Beta Corp' });
        f.type('relatedTo', '');
        assert.equal(f.values.organizationName, 'Beta Corp', 'Related To no longer owns it');
        f.type('contact', '');
        assert.equal(f.values.organizationName, '');
    });

    it('a saved record\'s fills count as the picker\'s (loadedFills / adopt)', async () => {
        const f = await makeForm({ contact: 'Asha Rao', contactNumber: '9876543210', contactEmail: '' });
        f.tracker.adopt('contact', ['contactNumber', 'contactEmail']);
        assert.equal(f.tracker.filledBy('contactNumber'), 'contact');
        f.type('contact', '');
        assert.equal(f.values.contactNumber, '');
    });

    it('adopt with values counts only fields still equal to the record', async () => {
        const f = await makeForm({ opportunity: 'OPP-1', serialNo: 'SER-1', invoiceNo: 'TYPED' });
        f.tracker.adopt('opportunity', { serialNo: 'SER-1', invoiceNo: 'INV-1' });
        f.type('opportunity', '');
        assert.equal(f.values.serialNo, '');
        assert.equal(f.values.invoiceNo, 'TYPED');
    });

    it('adopt does not replace a live pick made here, and does nothing on an empty picker', async () => {
        const f = await makeForm({ contactNumber: '1' });
        assert.equal(f.tracker.adopt('contact', ['contactNumber']), null);
        f.pick('contact', 'Asha Rao', { contactEmail: 'asha@acme.test' });
        f.tracker.adopt('contact', ['contactNumber']);
        f.type('contact', '');
        assert.equal(f.values.contactEmail, '', 'the pick made here still counts');
        assert.equal(f.values.contactNumber, '1', 'the loaded-record view was not taken over');
    });

    it('formReset (a record loaded) drops picks without taking anything back, and is safe to repeat', async () => {
        const f = await makeForm();
        f.pick('contact', 'Asha Rao', { contactNumber: '9876543210' });
        f.pick('organizationName', 'Acme Ltd', { accountAddress: 'Pune' });
        // Another record loaded: every value replaced at once.
        Object.assign(f.values, { contact: 'Ravi Kumar', contactNumber: '9123456780', organizationName: 'Acme Ltd', accountAddress: 'Mumbai' });
        f.tracker.formReset();
        f.tracker.formReset();
        assert.equal(f.tracker.filledBy('contactNumber'), undefined);
        assert.equal(f.tracker.filledBy('accountAddress'), undefined, 'the address changed: not the pick\'s any more');
        f.type('contact', '');
        f.type('organizationName', '');
        assert.equal(f.values.contactNumber, '9123456780');
        assert.equal(f.values.accountAddress, 'Mumbai');
    });

    it('forget leaves the filled values to the user', async () => {
        const f = await makeForm();
        f.pick('city', 'Pune', { state: 'Maharashtra' }, { onlyIfEmpty: true });
        f.tracker.forget('city');
        f.type('city', '');
        assert.equal(f.values.state, 'Maharashtra');
    });

    it('release returns the fields it took back', async () => {
        const f = await makeForm();
        f.pick('city', 'Pune', { state: 'Maharashtra' }, { onlyIfEmpty: true });
        assert.deepEqual(f.tracker.release('city'), ['state']);
        assert.equal(f.values.state, '');
        assert.deepEqual(f.tracker.release('city'), []);
    });

    it('record links: the id goes with its name and is skipped when the name is', async () => {
        const f = await makeForm({ organizationName: 'Typed Org' }, { organizationName: 'organizationId' });
        f.pick('contact', 'Asha Rao', { organizationName: 'Acme Ltd', organizationId: '42' }, { onlyIfEmpty: true });
        assert.equal(f.values.organizationName, 'Typed Org');
        assert.equal(f.values.organizationId, undefined, 'no id of Acme on Typed Org');
        f.type('organizationName', '');
        f.pick('contact', 'Ravi Kumar', { organizationName: 'Beta Corp', organizationId: '7' }, { onlyIfEmpty: true });
        assert.deepEqual([f.values.organizationName, f.values.organizationId], ['Beta Corp', '7']);
        f.type('contact', '');
        assert.deepEqual([f.values.organizationName, f.values.organizationId], ['', '']);
    });

    it('record links: a fill naming another record without its id unlinks the old id', async () => {
        const f = await makeForm({}, { organizationName: 'organizationId' });
        f.pick('relatedTo', 'OPP-1', { organizationName: 'Acme Ltd', organizationId: '42' });
        f.pick('contact', 'Ravi Kumar', { organizationName: 'Beta Corp' });
        assert.deepEqual([f.values.organizationName, f.values.organizationId], ['Beta Corp', '']);
    });
});

/** Every form picker that fills other fields goes through the shared tracker (`usePickerAutofill`). */
describe('form pickers use the shared picker autofill (CRM-568)', { skip }, () => {
    const COMPONENTS = path.join(FRONTEND_SRC, 'components');
    /** Picker callbacks a form uses to fill other fields from the picked record. */
    const PICK_CALLBACK = /\bon(SelectRecord|Picked)=/;
    /** Files that use a picker callback but fill nothing from it, with the reason. Keep it short. */
    const FILLS_NOTHING = new Map<string, string>([]);

    const files = (dir: string): string[] =>
        readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) return files(full);
            return entry.name.endsWith('.tsx') ? [full] : [];
        });

    it('a form that handles a pick uses usePickerAutofill', () => {
        const offenders = files(COMPONENTS)
            .map((file) => ({ file: path.relative(FRONTEND_SRC, file), text: readFileSync(file, 'utf8') }))
            .filter(({ file, text }) => PICK_CALLBACK.test(text) && !FILLS_NOTHING.has(file) && !/\busePickerAutofill\b/.test(text))
            .map(({ file }) => file);
        assert.deepEqual(
            offenders,
            [],
            'Fill fields from a picked record with usePickerAutofill (see .claude/rules/picker-autofill.md), so clearing the picker takes them back'
        );
    });

    it('the City field takes back the State it filled', () => {
        const address = readFileSync(path.join(COMPONENTS, 'forms/AddressPrimitives.tsx'), 'utf8');
        assert.match(address, /new PickerAutofill</);
        assert.match(address, /onStateFilled/);
    });
});
