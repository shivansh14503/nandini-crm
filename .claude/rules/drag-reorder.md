# Reorder by Drag and Drop, Never Up / Down Arrow Buttons

Wherever items can be put in order (lists, rules, fields, columns, sections, tabs, cards, badges, widgets), the user
moves them by **drag and drop**. Never add up / down (or left / right) arrow buttons to move an item. Project owner's
rule since 2026-12-09 (CRM-346).

1. **Lists**: the shared `useDragReorder` hook (`components/settings/form-customization/useDragReorder.ts`) with the
   `DragHandle` grip (`builderUi`) at the start of each row. Spread `getRowDragProps(item)` on the row. It works with
   mouse and touch (the grip has `touch-action: none`), auto-scrolls, and can move rows between groups.
2. **Keyboard** comes with the hook: Alt + ↑ / Alt + ↓ while focus is on any control in a row moves that row one
   place. No per-list code needed. Canvas builders that use dnd-kit (PDF template builder) use its `KeyboardSensor`;
   the Drawer Layout builder moves the selected item with Alt + arrow keys.
3. Items that must stay put (e.g. Web form's Name, always first) pass `getRowDragProps(item, false)` and show a
   disabled grip.
4. Number-input steppers (the up / down arrows inside a numeric field) are not reordering and stay.

See `docs/system-design.md` §8.39.
