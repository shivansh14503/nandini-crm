# Tab Picks the Option in Every Dropdown

In every dropdown (MUI `Autocomplete`, `Select`, `TextField select`, lookups, filters, Form Builder dropdown fields),
**Tab while the list is open picks an option and focus moves on**, like Enter:

1. **Autocomplete**: Tab (or Shift+Tab) picks the highlighted option, or the top option when none is highlighted,
   once the user worked the field (typed, used the arrow keys or clicked it open). Tabbing straight through a form
   never fills anything in. A multi-select picked from typed text keeps focus for the next value; a second Tab moves on.
2. **Select menu**: Tab picks the option that has focus, closes the menu and moves to the next field.
3. Nothing is picked when the list is closed, has no matches, or the option is disabled or already chosen.
   Enter, Escape and the arrow keys keep MUI's behaviour.

One app-wide handler does this: `TabSelectsDropdownOption` (`frontend-crm/src/components/common/`), mounted in the
root layout. New dropdowns get it for free, so:

- Build dropdowns from MUI `Autocomplete` / `Select` (or the shared fields built on them). Don't add per-field Tab
  handlers, and don't build a custom popup list for a value picker.
- A `freeSolo` field (typed text is a valid value) sets `data-tab-select="free-text"` on the `<Autocomplete>`: Tab then
  picks only a suggestion the user arrowed to and otherwise keeps the typed text.
- A list whose options aren't values (a search box that opens a record) sets `data-tab-select="off"`.

See `docs/system-design.md` §8.15.
