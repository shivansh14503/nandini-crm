# Section Names Show in Capital Letters

Project owner's rule since 2026-12-16 (CRM-579). Every section name in the app (form and record view section cards,
drawer sections, Convert Lead sections, Form Builder section headings and its preview, the Drawer Layout builder)
shows in **capital letters**.

1. **Through the shared components only**: `FormSection` / `SectionCard` (`@/components/forms`), `SectionLabel`, and
   `DrawerSectionCard` already render their title uppercase. New sections use them and get it for free.
2. **CSS, never the data**: the uppercase comes from `sectionTitleCaseSx` (`text-transform: uppercase` plus
   `letter-spacing: 0.05em`). Never `.toUpperCase()` a section name or save it in capitals; Form Builder names and
   renames stay stored as typed, and inputs that edit a name show it as typed.
3. A one-off section heading that can't use those components spreads `sectionTitleCaseSx` into its title `sx`.
4. Not sections: tab names, field labels, page titles, buttons and dropdown options listing sections keep their case.

See `docs/system-design.md` §8.23.
