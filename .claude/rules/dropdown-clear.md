# Every Dropdown Has a Clear (×) Button

Project owner's rule since 2026-12-24 (CRM-704). Every dropdown field shows a × inside, beside its arrow, that empties
it, so a value picked by accident can be taken back.

1. **`Select`** comes from `@/components/common/Select`, never from `@mui/material` (ESLint refuses it). `TextField select`
   uses it through the theme. `RhfSelect` / `StyledSelect` are built on it. An `Autocomplete` has its own ×: don't set
   `disableClearable` on a field that may be empty.
2. **What the × goes back to**:
   - `RhfSelect` / `StyledSelect`: empty. A required field then asks for a value on save.
   - a menu with an empty option (`value=""`: "All", "None") and a multi-select: that, on their own.
   - any other `Select` / `TextField select` that may be empty: `clearTo=""` (`slotProps={{ select: { clearTo: '' } }}`).
     Its `onChange` must take `''` (no `Number('')`).
   - a filter or setting whose "nothing picked" is a named option (`ALL`, `NONE`, `DEFAULT`): `clearTo={ALL}`.
3. **Fields that are never empty** (Status, Sales Stage, Left Job, Yes / No fields with a default; the API turns a blank
   one into its default): `<RhfSelect alwaysSet>`. The × undoes the pick, back to the value the form opened with, and
   shows only after a change. Never let a cleared status save silently as the default.
4. **No ×**: a dropdown that always holds a value with no neutral one (rows per page, a unit, a sort order, a condition's
   operator, an admin page's Module switcher) and locked, disabled or read-only fields.
5. The × takes 28px: leave room for it in narrow columns.

See `docs/system-design.md` §8.66.
