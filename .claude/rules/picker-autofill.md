# What a Picker Fills Goes Away With the Pick

Project owner's rule since 2026-12-16 (CRM-568). When picking something in a field fills other fields of the form
(a record picker or lookup that opens the Select modal, Related To, Nature of Call, a line item's product, a City
filling its State), **clearing that pick takes those values back**:

1. **Cleared, typed over or emptied**: the picker's ×, backspace, typing another name over it, or the form emptying it
   (clearing the organization clears its contact) empties every field the pick filled. A field with a starting value
   goes back to that value instead (`restore`, e.g. Ticket Priority).
2. **Only what the pick put there**: a field the user typed or edited after the pick keeps the user's value. A value the
   user had before the pick, equal to the record's, stays too.
3. **Another record picked**: its values replace the old pick's; a field the new record has no value for is taken back.
   Values that arrive later (a full record fetched after the pick) are dropped once the pick is gone.
4. **Saved records too**: on an edit form, the fields the picker fills count as filled by the record it names, so
   clearing the picker there takes them back as well.

**Use the shared tracker, never per-form code** (no `onClearRecord` that empties filled fields, no `setValue` of a
picked record's values, no "filled from" refs of your own):

- **React Hook Form**: `usePickerAutofill(methods?, { linkedIds, loadedFills })` from `@/components/forms`. Every value a
  pick fills goes through `autofill.pick(source, values, options)`; values fetched later go through the `PickerFill`
  it returns (`picked.fill(...)`, `picked.current`) or `autofill.fillPicked(source, values)`.
  - `loadedFills`: picker → the fields its pick fills, so a loaded record's values count as the picker's (rule 4). For
    values that depend on the record, `autofill.adopt(source, values)` once it is fetched (the contract's opportunity).
  - `linkedIds`: record links, name → id (`organizationName` → `organizationId`). The id empties whenever its name is
    typed over, cleared or emptied, and is only filled together with its name.
  - `onlyIfEmpty`: fill only an empty field (or one this picker filled), never over the user's value.
  - `restore`: taking back puts the field's value from before the pick back, instead of emptying it.
- **Outside React Hook Form**: the framework-free `PickerAutofill` class (`frontend-crm/src/utils/pickerAutofill.ts`)
  with a `get` / `set` pair, as the City field does for its State (`CityAutocompleteField`, `onStateFilled`).
- **Line items**: what a product fills (Description, Rate, GST) goes back with the product (`withoutProductFills` in
  `CrmLineItemsSection`).

Not pickers: Field Rules' Set value (the admin's rule decides), Convert Lead (unlinking an existing organization or
contact restores the lead's own values, which is rule 1's `restore`), the quotation Terms templates (they take back
only text still unchanged) and fields that only check or suggest (duplicate checks, PIN code).

`backend-crm/src/validators/pickerAutofill.test.ts` runs the tracker and fails when a form component handles
`onSelectRecord` / `onPicked` without `usePickerAutofill`. See `docs/system-design.md` §8.57.
