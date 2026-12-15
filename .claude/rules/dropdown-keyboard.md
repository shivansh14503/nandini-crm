# Tab Picks the Option in Every Dropdown

In every dropdown (MUI `Autocomplete`, `Select`, `TextField select`, lookups, filters, Form Builder dropdown fields),
**Tab while the list is open picks an option and focus moves on**, like Enter:

1. **Top match highlighted while filtering**: every Autocomplete highlights the first matching option on each keystroke
   (and when the filtered list changes, or the selected / top option when it opens), through `autoHighlight: true` in
   the theme's `MuiAutocomplete.defaultProps`. The arrow keys move the highlight. Don't set `autoHighlight={false}`.
2. **Autocomplete**: Tab (or Shift+Tab) picks the highlighted option, or the top option when none is highlighted,
   once the user worked the field (typed, used the arrow keys or clicked it open). Tabbing straight through a form
   never fills anything in. A multi-select picked from typed text keeps focus for the next value; a second Tab moves on.
3. **Select menu**: Tab picks the option that has focus, closes the menu and moves to the next field.
4. Nothing is picked when the list is closed, has no matches, or the option is disabled or already chosen.
   Enter picks the highlighted option too (free-text fields included); Escape closes the list and keeps typed text.

One app-wide handler does this: `TabSelectsDropdownOption` (`frontend-crm/src/components/common/`), mounted in the
root layout. New dropdowns get it for free, so:

- Build dropdowns from MUI `Autocomplete` / `Select` (or the shared fields built on them). Don't add per-field Tab
  handlers, and don't build a custom popup list for a value picker.
- A `freeSolo` field (typed text is a valid value) works the same: Tab / Enter pick the highlighted suggestion, Escape
  closes the list and keeps the typed text, and text with no matching suggestion stays as typed.
- A list whose options aren't values (a search box that opens a record) sets `data-tab-select="off"`.

**Empty lists say so** (CRM-532): an open dropdown with nothing to pick shows "No options available" (or "No results
for "…"" after a search), app-wide from the theme. Don't add a one-off "No matches" text; pass `noOptionsText` /
`emptyText` (StyledSelect, RhfSelect) only for a more useful hint, e.g. where the options come from.

See `docs/system-design.md` §8.15.
