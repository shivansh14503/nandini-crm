# Save / Cancel Buttons: One Placement Everywhere

Project owner's rule since 2026-12-17 (CRM-587): Save / Cancel / Reset buttons look and sit the same on every page.

1. **Use the shared group**: `SaveActions` from `@/components/common/SaveActions`. Never hand-place Save / Cancel
   buttons in a page or card.
2. **Order**: right-aligned, left to right Reset → other secondary actions (`extra`) → Cancel → primary Save last.
   Labels `Reset to built-in`, `Cancel`, `Save changes` (or `Save <thing>`). No "Discard"; Cancel stays visible and is
   disabled until there are changes.
3. **Where**: a page that saves as a whole: in its header card, `AdminPageHeader` (`@/components/settings/AdminPageHeader`)
   `actions`. A card that saves on its own: at its bottom, right-aligned. Record forms use `FormStickyFooter`;
   dialogs `DialogActions` with Cancel before the primary.
4. **Disabled primary** is muted (theme + `primaryButtonSx`); don't add per-button `&.Mui-disabled` colors.

See `docs/system-design.md` §8.62.
