# Drawers, Dialogs and Forms Load When First Opened

Since 2026-12-31 (CRM-760, performance audit). A page loads only what it shows at once. A list used to carry its
drawer, its form, the form field library, the address lists and the text editor (3.5 to 4 MB of scripts); it now
needs about 2 MB. Keep it that way:

1. **A drawer or dialog opened by a click is built with `lazyOnOpen`** (`@/components/common/lazyOnOpen`), never a
   plain import: `const LeadDetailDrawer = lazyOnOpen(() => import('./LeadDetailDrawer').then((m) => m.LeadDetailDrawer));`.
   Every record drawer (`*DetailDrawer`), wherever it opens, and any dialog that brings form fields with it. Pass
   `preloadWhenIdle` for the one drawer a page is there to open.
2. **Import the one thing from its own file, not from an index file.** The bundler keeps everything an `index.ts`
   re-exports. Record modules have no index file (import `LeadsMasterView`, `LeadForm`… from their own files). Outside
   a record form, take `SectionCard`, `FormGrid`, `ReadOnlyField` from their files (`@/components/forms/SectionCard`),
   not from `@/components/forms`. Don't add `export *` lines for heavy components to an index file.
3. **A drawer never imports from a form file.** What both need (a form's tab list) lives in its own small file
   (`leads/leadFormTabs.tsx`).
4. **The text editor** (TipTap) is reached only through `FormattedTextInput` / `RhfFormattedTextField`, which fetch
   it when the field is shown.
5. **Code that fails to load must not take the page down** (unsaved edits go with it): `lazyOnOpen` closes and shows
   a toast; for anything else use `useLazyCode` (`@/hooks/useLazyCode`) and handle `failed`.

`backend-crm/src/validators/firstLoadImports.test.ts` fails, with the chain of imports, when a list, global search,
the dashboard or Reports reaches a drawer, a form or the form library through plain imports. See
`docs/system-design.md` §8.1a.
