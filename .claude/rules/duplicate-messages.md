# Every Duplicate Message Shows the Record and Links to It

Project owner's rule since 2026-12-09 (CRM-360). Every duplicate error or warning, for any field in any module
(live check under a field, a save refused or warned with 409, Convert Lead, import results), must look and work like
the organization, contact and email duplicate notes:

1. **Show what matched**: the existing record's module chip, number (when shown) and name, and its organization /
   owner. A record the user can't open reads "A contact you can't open", without a link.
2. **Give a View link** that opens the existing record in a new tab, so the form being filled isn't lost.
3. **Use the shared pieces**, never a one-off sentence:
   - under a field: `ExistingRecordMatches` (`components/forms`), via `useDuplicateFieldCheck` `notices`. A Block's
     `duplicate` field error shows the red note in place of its sentence (`fieldHelperText`);
   - a save's 409 (`DUPLICATE_WARNING` and `DUPLICATE_RECORD`): `useDuplicateConfirm` → `DuplicateWarningDialog`;
   - a server error marked on a field: `serverFieldErrorType(err)` so a refused duplicate is a `duplicate` error.
4. **The server sends the record**: every duplicate payload carries the matches (`DuplicateMatchDto`: id, module, code,
   name), as `duplicates.matches` on a 409, `matches` on `check-unique` and on import rows. Don't return a duplicate
   message without them.

Names of admin settings (roles, groups, dropdown options, field sets) are not CRM records and keep their plain
message. See `docs/system-design.md` §8.17.
