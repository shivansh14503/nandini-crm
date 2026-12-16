'use client';

import { useEffect } from 'react';
import { useFormContext, type FieldPath, type FieldValues, type UseFormReturn } from 'react-hook-form';
import { PickerAutofill } from '@/utils/pickerAutofill';

export type { AutofillOptions, AutofillValues, PickerFill } from '@/utils/pickerAutofill';

type FormMethods<T extends FieldValues> = Pick<UseFormReturn<T>, 'control' | 'getValues' | 'setValue' | 'getFieldState' | 'watch'>;

/** One tracker per form, shared by its sections and fields, so a pick in one sees what a pick in another filled. */
const trackers = new WeakMap<object, PickerAutofill<string>>();

function trackerOf<T extends FieldValues>({ control, getValues, setValue, getFieldState }: FormMethods<T>): PickerAutofill<FieldPath<T>> {
    let tracker = trackers.get(control);
    if (!tracker) {
        tracker = new PickerAutofill<string>({
            get: (field) => getValues(field as FieldPath<T>),
            set: (field, value, change) =>
                setValue(field as FieldPath<T>, value as never, {
                    shouldDirty: true,
                    // A fill re-checks the field; a value taken back is checked only to drop an error it showed.
                    shouldValidate: change === 'fill' || getFieldState(field as FieldPath<T>).invalid,
                }),
        });
        trackers.set(control, tracker);
    }
    return tracker as unknown as PickerAutofill<FieldPath<T>>;
}

export interface PickerAutofillOptions<T extends FieldValues> {
    /**
     * Record links, name field → id field (`organizationName` → `organizationId`): the user changing the name (typing
     * over it, its ×), or the name being emptied in any way, unlinks the record by emptying the id; an id is only ever
     * filled together with its name.
     */
    linkedIds?: Partial<Record<FieldPath<T>, FieldPath<T>>>;
    /**
     * Picker → fields a saved record's pick filled (`contact` → `contactNumber`, `contactEmail`). On a record loaded into
     * the form, and the values the form opens with, those fields count as filled by the record the picker names, so
     * clearing the picker on a saved record takes them back too.
     */
    loadedFills?: Partial<Record<FieldPath<T>, readonly FieldPath<T>[]>>;
}

/**
 * Picker autofill for a React Hook Form (CRM-568, .claude/rules/picker-autofill.md): every value a picked record fills
 * into the form goes through `pick` (or the `PickerFill` it returns, for values that arrive later), and is taken back
 * when that picker is cleared (×, backspace), typed over, emptied by the form (e.g. clearing the organization clears its
 * contact) or given another record, wherever the field still holds what the pick filled. Values the user typed or
 * edited always stay. Pass the form's methods when the hook runs outside its FormProvider.
 *
 * ```tsx
 * const autofill = usePickerAutofill<TicketFormData>(methods, { loadedFills: { contact: ['contactNumber', 'contactEmail'] } });
 * const handleContactPicked = (contact: Contact) =>
 *     autofill.pick('contact', { contactNumber: contact.mobile, contactEmail: primaryEmail(contact) });
 * ```
 */
export function usePickerAutofill<T extends FieldValues>(form?: FormMethods<T> | null, options: PickerAutofillOptions<T> = {}): PickerAutofill<FieldPath<T>> {
    const context = useFormContext<T>();
    const methods = (form ?? context) as FormMethods<T>;
    const tracker = trackerOf(methods);
    const { watch, getValues, setValue } = methods;
    // Options are usually inline objects: compared by content, so the subscription isn't renewed on every render.
    const linksKey = JSON.stringify(options.linkedIds ?? {});
    const fillsKey = JSON.stringify(options.loadedFills ?? {});

    useEffect(() => {
        const linkedIds = JSON.parse(linksKey) as Record<string, FieldPath<T>>;
        const loadedFills = JSON.parse(fillsKey) as Record<string, FieldPath<T>[]>;
        tracker.addLinks(linkedIds as Partial<Record<FieldPath<T>, FieldPath<T>>>);
        const adoptLoaded = () => {
            for (const [source, fields] of Object.entries(loadedFills)) tracker.adopt(source as FieldPath<T>, fields);
        };
        adoptLoaded();
        const { unsubscribe } = watch((_values, { name, type }) => {
            if (!name) {
                // A record loaded: its own values are the reference from now on.
                tracker.formReset();
                adoptLoaded();
                return;
            }
            const idField = linkedIds[name];
            const unlinks = type === 'change' || !String(getValues(name as FieldPath<T>) ?? '').trim();
            if (idField && unlinks && getValues(idField)) setValue(idField, '' as never, { shouldDirty: true });
            tracker.fieldChanged(name as FieldPath<T>);
        });
        return unsubscribe;
    }, [tracker, watch, getValues, setValue, linksKey, fillsKey]);

    return tracker;
}
