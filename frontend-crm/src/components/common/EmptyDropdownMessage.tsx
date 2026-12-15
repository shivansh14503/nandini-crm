'use client';

import { useEffect, useState } from 'react';

/**
 * What an open dropdown says when it has nothing to pick (CRM-532). One muted, non-selectable row, never a blank
 * sliver:
 * - the list has no options at all: {@link NO_OPTIONS_TEXT} (or the field's own hint, e.g. where options come from);
 * - the typed search matched nothing: `No results for "<typed text>"`.
 *
 * Wired app-wide in `theme.ts`: `MuiAutocomplete.defaultProps.noOptionsText` renders {@link NoOptionsMessage}, and a
 * `MuiMenu` list rule shows the same row in any `Select` / `TextField select` menu with no items. `StyledSelect` /
 * `RhfSelect` render it as a real row and take a field hint (`emptyText`). A field passes its own `noOptionsText`
 * only when it says something more useful (what to do first, where options come from). See
 * `docs/system-design.md` §8.15.
 */
export const NO_OPTIONS_TEXT = 'No options available';

/**
 * Put this class on a `MenuItem` that only carries a value and is never shown (`display: 'none'`), so the empty menu
 * row still appears when it is the menu's only item.
 */
export const HIDDEN_MENU_ITEM_CLASS = 'crm-hidden-menu-item';

/** The look of the empty row, shared by Autocomplete popups and Select menus. */
export const emptyDropdownRowSx = {
    padding: '10px 16px',
    fontSize: '0.85rem',
    lineHeight: 1.45,
    color: 'var(--mui-palette-text-secondary)',
    cursor: 'default',
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
} as const;

export function noResultsText(query: string): string {
    return `No results for "${query}"`;
}

/** The text of the Autocomplete input the popup belongs to: the focused combobox while the popup is open. */
function focusedComboboxInput(): HTMLInputElement | null {
    if (typeof document === 'undefined') return null;
    const el = document.activeElement;
    return el instanceof HTMLInputElement && el.closest('.MuiAutocomplete-root') ? el : null;
}

/**
 * Default `noOptionsText` of every Autocomplete. MUI gives the popup no access to the typed text, so this reads the
 * focused combobox (the popup only shows while its input has focus) and follows its typing.
 */
export function NoOptionsMessage() {
    const [query, setQuery] = useState(() => focusedComboboxInput()?.value.trim() ?? '');
    useEffect(() => {
        const input = focusedComboboxInput();
        if (!input) return;
        const sync = () => setQuery(input.value.trim());
        sync();
        input.addEventListener('input', sync);
        return () => input.removeEventListener('input', sync);
    }, []);
    return <>{query ? noResultsText(query) : NO_OPTIONS_TEXT}</>;
}
