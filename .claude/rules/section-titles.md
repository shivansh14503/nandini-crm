# Section Names Show in Capital Letters

Project owner's rule since 2026-12-16 (CRM-579, CRM-580). Every section name in the app shows in **capital letters**:
form and record view section cards, drawer sections, Convert Lead sections, Form Builder section headings and its
preview, the Drawer Layout builder, **admin card headers** (the title in a `panelHeaderSx` band, System Health cards)
and **section titles inside dialogs and admin drawers** (record merge, import, user import, duplicate rule, IndiaMART,
audit entry, mass update, record Emails tab).

1. **Through the shared components only**: `FormSection` / `SectionCard` (`@/components/forms`), `SectionLabel`, and
   `DrawerSectionCard` already render their title uppercase. New sections use them and get it for free.
2. **CSS, never the data**: the uppercase comes from `sectionTitleCaseSx` (`text-transform: uppercase` plus
   `letter-spacing: 0.05em`). Never `.toUpperCase()` a section name or save it in capitals; Form Builder names and
   renames stay stored as typed, and inputs that edit a name show it as typed.
3. A heading that can't use those components (an admin card's title, a dialog's section title, a local
   `sectionTitleSx`) spreads `sectionTitleCaseSx` into its title `sx`. Only the title: the hint under it keeps its case.
4. Not sections: tab names, field labels, page titles, dialog titles, buttons, hints and dropdown options listing
   sections keep their case. A card headed by a record's own name or a sentence (a person, an email template, a
   dropdown's name, an integration provider, a mass-update run summary) keeps that name as typed.

See `docs/system-design.md` §8.23.
