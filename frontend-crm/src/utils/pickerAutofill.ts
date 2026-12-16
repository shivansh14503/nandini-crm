/**
 * Picker autofill (CRM-568): what a picked record fills into a form goes away again when the pick does.
 *
 * A picker (record picker / lookup, Related To, a Nature of Call…) often fills other fields of the form from the record
 * picked: a contact's number and email, an organization's address, an opportunity's serial and invoice. This keeps
 * track of what each pick filled and takes it back when the picker is cleared, typed over or given another record,
 * but only where the field still holds what the pick put there: a value the user typed or edited always stays.
 *
 * Framework-free (no React, no React Hook Form): `usePickerAutofill` (components/forms/rhf) runs it on a form, and the
 * backend tests run it as is (backend-crm/src/validators/pickerAutofill.test.ts). See .claude/rules/picker-autofill.md.
 */

/** How the tracker reads and writes the form's fields. */
export interface AutofillFormAccess<F extends string> {
    get(field: F): unknown;
    /** `takeBack`: the pick is being undone (the value goes back to empty, or what it was before the pick). */
    set(field: F, value: string, change: 'fill' | 'takeBack'): void;
}

export interface AutofillOptions {
    /**
     * Fill only a field that is empty or still holds what this picker filled before; a value the user typed stays.
     * Without it (the default) the picked record's value replaces whatever the field holds.
     */
    onlyIfEmpty?: boolean;
    /**
     * Taking the pick back puts the value the field had before the pick (e.g. a starting Ticket Priority) back, instead
     * of emptying the field.
     */
    restore?: boolean;
}

/** The values a picked record gives, by field. Empty (`''`, null, undefined): the record has none for it. */
export type AutofillValues<F extends string> = Partial<Record<F, string | null | undefined>>;

/** A pick, for values that arrive later (a full record fetched after the pick). */
export interface PickerFill<F extends string> {
    /** False once the picker no longer names the record (cleared, typed over or picked again): late values are dropped. */
    readonly current: boolean;
    /** Fills more values from the picked record, as the pick did; a no-op once the pick is gone. */
    fill(values: AutofillValues<F>, options?: AutofillOptions): void;
}

interface FilledValue {
    /** What the pick wrote. */
    value: string;
    /** What the field goes back to when the pick is taken back. */
    clearTo: string;
}

interface PickState<F extends string> {
    /** The picker's text when the record was picked: the pick stands while the picker still says this. */
    label: string;
    /** Bumped on every pick, so values arriving for an earlier pick of the same picker are dropped. */
    token: number;
    /** Taken over from a record loaded into the form (not picked here): replaced on the next load. */
    loaded: boolean;
    filled: Map<F, FilledValue>;
}

/** A field value as text, trimmed ('' for none). */
export const autofillText = (value: unknown): string => (typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim());

/** Whether a field still holds the value a pick filled (outer spaces ignored). */
export const sameAutofillValue = (a: unknown, b: unknown): boolean => autofillText(a) === autofillText(b);

/** Whether the picker's text still names the record picked (case and outer spaces ignored, as typed names resolve). */
const samePickerText = (a: unknown, b: unknown): boolean => autofillText(a).toLowerCase() === autofillText(b).toLowerCase();

const NO_OPTIONS: AutofillOptions = {};

/** Tracks, per picker field, the values its pick filled into the form, and takes them back when the pick goes. */
export class PickerAutofill<F extends string> {
    private readonly picks = new Map<F, PickState<F>>();
    /** Record links (name field → id field): an id is filled only together with its name. */
    private readonly links = new Map<F, F>();
    private sequence = 0;

    constructor(private readonly form: AutofillFormAccess<F>) {}

    /** Names a record link: the id field follows its name field (an id is never filled into another name). */
    addLinks(links: Partial<Record<F, F>> | undefined): void {
        for (const [name, id] of Object.entries(links ?? {}) as [F, F | undefined][]) if (id) this.links.set(name, id);
    }

    /**
     * A record was picked in `source`: fills `values` into the form and remembers what it filled. Call it once the
     * picker field holds the picked record's text (RhfLookup has set it before `onSelectRecord`). What the previous
     * pick of `source` filled and this record doesn't is taken back (where the user hasn't changed it).
     */
    pick(source: F, values: AutofillValues<F>, options: AutofillOptions = NO_OPTIONS): PickerFill<F> {
        const previous = this.picks.get(source);
        const pick: PickState<F> = { label: autofillText(this.form.get(source)), token: ++this.sequence, loaded: false, filled: new Map() };
        this.picks.set(source, pick);
        if (previous) {
            for (const [field, filled] of previous.filled) {
                if (autofillText(values[field])) pick.filled.set(field, filled);
                else this.takeBack(source, field, filled);
            }
        }
        this.write(source, pick, values, options);
        return this.handle(source, pick.token);
    }

    /**
     * Adds values to the pick `source` still names (e.g. what a typed name resolved to), as `pick` would; `null` when
     * nothing is picked there (call `pick` then).
     */
    fillPicked(source: F, values: AutofillValues<F>, options: AutofillOptions = NO_OPTIONS): PickerFill<F> | null {
        const pick = this.livePick(source);
        if (!pick) return null;
        this.write(source, pick, values, options);
        return this.handle(source, pick.token);
    }

    /**
     * A record loaded into the form (a saved record, or values the form opens with): `fields` holding a value count as
     * filled by the record `source` names, so clearing that picker takes them back as if it had been picked here.
     * Given values (`{ field: value }`), only fields still equal to them count. Kept only while nothing is picked there.
     */
    adopt(source: F, fields: readonly F[] | AutofillValues<F>): PickerFill<F> | null {
        const existing = this.picks.get(source);
        if (existing && !existing.loaded && samePickerText(this.form.get(source), existing.label)) return this.handle(source, existing.token);
        const label = autofillText(this.form.get(source));
        if (!label) {
            if (existing) this.picks.delete(source);
            return null;
        }
        const pick: PickState<F> = { label, token: ++this.sequence, loaded: true, filled: new Map() };
        const entries: [F, unknown][] = Array.isArray(fields)
            ? (fields as readonly F[]).map((field) => [field, this.form.get(field)])
            : (Object.entries(fields) as [F, unknown][]);
        for (const [field, expected] of entries) {
            const current = this.form.get(field);
            if (!autofillText(current) || !sameAutofillValue(current, expected)) continue;
            pick.filled.set(field, { value: autofillText(current), clearTo: '' });
        }
        this.picks.set(source, pick);
        return this.handle(source, pick.token);
    }

    /** Takes back what `source`'s pick filled, where the field still holds it; returns the fields taken back. */
    release(source: F): F[] {
        const pick = this.picks.get(source);
        if (!pick) return [];
        // Gone before anything is written, so the writes it causes can't release it again.
        this.picks.delete(source);
        const taken: F[] = [];
        for (const [field, filled] of pick.filled) if (this.takeBack(source, field, filled)) taken.push(field);
        return taken;
    }

    /** `field` changed: when it is a picker that no longer says the record picked there, that pick is taken back. */
    fieldChanged(field: F): void {
        const pick = this.picks.get(field);
        if (pick && !samePickerText(this.form.get(field), pick.label)) this.release(field);
    }

    /**
     * The whole form was replaced (a record loaded): picks whose picker still names the record stay (a refresh keeps
     * the user's edits), every other pick is dropped without taking anything back. Safe to call more than once.
     */
    formReset(): void {
        for (const [source, pick] of this.picks) {
            if (!samePickerText(this.form.get(source), pick.label)) {
                this.picks.delete(source);
                continue;
            }
            for (const [field, filled] of pick.filled) if (!sameAutofillValue(this.form.get(field), filled.value)) pick.filled.delete(field);
        }
    }

    /** Forgets `source`'s pick, leaving what it filled as it is (it becomes the user's). */
    forget(source: F): void {
        this.picks.delete(source);
    }

    /** The picker whose pick filled the value `field` holds now (for a hint such as "From the selected contact"). */
    filledBy(field: F): F | undefined {
        for (const [source, pick] of this.picks) {
            const filled = pick.filled.get(field);
            if (filled && sameAutofillValue(this.form.get(field), filled.value)) return source;
        }
        return undefined;
    }

    private livePick(source: F): PickState<F> | undefined {
        const pick = this.picks.get(source);
        return pick && samePickerText(this.form.get(source), pick.label) ? pick : undefined;
    }

    private handle(source: F, token: number): PickerFill<F> {
        const live = () => {
            const pick = this.picks.get(source);
            return pick && pick.token === token ? pick : undefined;
        };
        return {
            get current() {
                return Boolean(live());
            },
            fill: (values, options = NO_OPTIONS) => {
                const pick = live();
                if (pick) this.write(source, pick, values, options);
            },
        };
    }

    /** Another live pick holds `field` at `value` too (both filled the same value): it stays while that pick does. */
    private heldElsewhere(source: F, field: F, value: unknown): boolean {
        for (const [other, pick] of this.picks) {
            if (other === source) continue;
            const filled = pick.filled.get(field);
            if (filled && sameAutofillValue(filled.value, value)) return true;
        }
        return false;
    }

    /** Puts `field` back as it was before the pick, if it still holds what the pick filled. */
    private takeBack(source: F, field: F, filled: FilledValue): boolean {
        const current = this.form.get(field);
        if (!sameAutofillValue(current, filled.value) || this.heldElsewhere(source, field, current)) return false;
        if (!sameAutofillValue(current, filled.clearTo)) {
            this.form.set(field, filled.clearTo, 'takeBack');
            // A record name taken back no longer names the record: its link goes with it.
            this.unlink(field, 'takeBack');
        }
        return true;
    }

    /** `name` (a record link's name field) changed: its id no longer applies, whoever filled it. */
    private unlink(name: F, change: 'fill' | 'takeBack'): void {
        const id = this.links.get(name);
        if (!id || !autofillText(this.form.get(id))) return;
        for (const pick of this.picks.values()) pick.filled.delete(id);
        this.form.set(id, '', change);
    }

    private write(source: F, pick: PickState<F>, values: AutofillValues<F>, options: AutofillOptions): void {
        const ids = new Set(this.links.values());
        const skipped = new Set<F>();
        const entries = Object.entries(values) as [F, string | null | undefined][];
        // Names before ids, so an id is skipped with the name it belongs to.
        entries.sort(([a], [b]) => Number(ids.has(a)) - Number(ids.has(b)));
        for (const [field, raw] of entries) {
            const value = raw ?? '';
            const current = this.form.get(field);
            const prior = pick.filled.get(field);
            const ours = Boolean(prior && sameAutofillValue(current, prior.value));
            const name = ids.has(field) ? [...this.links].find(([, id]) => id === field)?.[0] : undefined;
            if (name !== undefined && skipped.has(name)) continue;
            if (!autofillText(value)) {
                // The record has none: what this pick filled before goes; the user's own value stays.
                if (prior) {
                    pick.filled.delete(field);
                    if (ours) this.takeBack(source, field, prior);
                }
                if (!ours) skipped.add(field);
                continue;
            }
            if (options.onlyIfEmpty && autofillText(current) && !ours) {
                skipped.add(field);
                continue;
            }
            if (sameAutofillValue(current, value)) {
                // Already there: filled by this pick only if it was before, or another pick holds it (then both do).
                if (ours || this.heldElsewhere(source, field, value)) pick.filled.set(field, prior ?? { value: autofillText(value), clearTo: '' });
                continue;
            }
            this.claim(source, field);
            pick.filled.set(field, { value: autofillText(value), clearTo: ours ? prior!.clearTo : options.restore ? autofillText(current) : '' });
            this.form.set(field, value, 'fill');
            // Another name: the previous record's link goes, unless this record gives its own (filled next).
            const id = this.links.get(field);
            if (id && !autofillText(values[id])) this.unlink(field, 'fill');
        }
    }

    /** `field` is being filled by `source`'s pick: no other pick takes it back any more. */
    private claim(source: F, field: F): void {
        for (const [other, pick] of this.picks) if (other !== source) pick.filled.delete(field);
    }
}
