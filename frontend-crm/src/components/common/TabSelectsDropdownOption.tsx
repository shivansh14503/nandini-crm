'use client';

import { useEffect } from 'react';

/**
 * App-wide keyboard rule: **Tab in an open dropdown picks an option**, like Enter, and focus still moves on.
 * Mounted once in the root layout; renders nothing, so every dropdown (MUI `Autocomplete`, `Select`,
 * `TextField select`) follows it without per-field code. See `.claude/rules/dropdown-keyboard.md`.
 *
 * - **Autocomplete**: Tab (or Shift+Tab) picks the highlighted option, or the top option when none is highlighted.
 *   Every Autocomplete auto-highlights its top match while the user types (`autoHighlight` default in theme.ts; the
 *   arrow keys move it), so what Tab picks is the option shown highlighted. Free-text fields (`freeSolo`) work the
 *   same way: Escape closes the list and keeps the typed text. Only after the user worked the field (typed, used the
 *   arrow keys, or clicked it open), so tabbing through a form never fills anything in. Multi-selects stay in the
 *   field after a pick made from typed text, so the next one can be typed; a second Tab moves on.
 * - **Enter** in an Autocomplete picks the highlighted option as well, `freeSolo` fields included (MUI on its own would
 *   commit the typed text there).
 * - **Select menu**: Tab picks the option that has focus in the open menu, closes it and moves to the next field.
 * - Nothing happens when the list is closed, has no options, or the highlighted option is disabled or already
 *   chosen (a click would de-select it in a multi-select).
 *
 * Opt-out on the `<Autocomplete>` (its extra props land on the root element): `data-tab-select="off"` leaves Tab
 * alone (e.g. a search box whose options navigate away).
 */

/** Combobox inputs the user worked since they got focus. */
const engaged = new WeakSet<Element>();
const IGNORED_KEYS = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'Escape', 'CapsLock']);

function autocompleteInput(target: EventTarget | null): HTMLInputElement | null {
    if (!(target instanceof HTMLInputElement) || target.getAttribute('role') !== 'combobox') return null;
    return target.closest('.MuiAutocomplete-root') ? target : null;
}

function tabSelectOff(input: HTMLElement): boolean {
    return input.closest('[data-tab-select]')?.getAttribute('data-tab-select') === 'off';
}

function isPickable(option: Element | null): option is HTMLElement {
    return (
        option instanceof HTMLElement &&
        option.getAttribute('role') === 'option' &&
        option.getAttribute('aria-disabled') !== 'true' &&
        option.getAttribute('aria-selected') !== 'true'
    );
}

/** Elements Tab can reach, in document order. */
function tabbables(root: ParentNode, exclude: Element | null): HTMLElement[] {
    const selector =
        'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]';
    return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
        (el) =>
            el.tabIndex >= 0 &&
            !(el as HTMLInputElement).disabled &&
            !el.closest('[inert]') &&
            !exclude?.contains(el) &&
            el.getClientRects().length > 0
    );
}

function focusNeighbour(from: HTMLElement, backwards: boolean, exclude: Element | null) {
    // Stay inside the dialog / drawer the field sits in, like the focus trap does.
    const scope = from.closest<HTMLElement>('.MuiModal-root') ?? document.body;
    const list = tabbables(scope, exclude);
    const index = list.indexOf(from);
    if (index === -1) return;
    list[index + (backwards ? -1 : 1)]?.focus();
}

function handleAutocompleteTab(event: KeyboardEvent, input: HTMLInputElement) {
    if (input.getAttribute('aria-expanded') !== 'true' || !engaged.has(input)) return;
    if (tabSelectOff(input)) return;
    const listboxId = input.getAttribute('aria-controls');
    const listbox = listboxId ? document.getElementById(listboxId) : null;
    if (!listbox) return;

    const activeId = input.getAttribute('aria-activedescendant');
    const highlighted = activeId ? document.getElementById(activeId) : null;
    // The highlighted option is the top match (auto-highlight) or the one the user arrowed to; the top-option
    // fallback covers an Autocomplete that turned `autoHighlight` off.
    const option = highlighted ?? listbox.querySelector('[role="option"]:not([aria-disabled="true"])');
    if (!isPickable(option)) return;

    const typed = input.value.trim() !== '';
    engaged.delete(input);
    // Multi-select picked from typed text: stay so the next value can be typed. Otherwise Tab moves on as usual.
    if (listbox.getAttribute('aria-multiselectable') === 'true' && typed) event.preventDefault();
    // A click runs MUI's own selection (value mapping, multiple, onChange). React re-renders before the browser
    // moves focus, so the blur that follows sees the picked value.
    option.click();
}

/**
 * Enter picks the highlighted option too. MUI already does that, except in a `freeSolo` field, where Enter commits
 * the typed text over an auto-highlighted option; here the highlighted top match is what the user sees as chosen, so
 * Enter picks it like Tab does (Escape keeps the typed text).
 */
function handleAutocompleteEnter(event: KeyboardEvent, input: HTMLInputElement) {
    if (input.getAttribute('aria-expanded') !== 'true' || tabSelectOff(input)) return;
    const activeId = input.getAttribute('aria-activedescendant');
    const option = activeId ? document.getElementById(activeId) : null;
    if (!isPickable(option)) return;
    // MUI's own Enter handler must not run as well: in a freeSolo field it would put the typed text back.
    event.preventDefault();
    event.stopPropagation();
    engaged.delete(input);
    option.click();
}

function handleSelectMenuTab(event: KeyboardEvent, option: HTMLElement) {
    const listbox = option.closest<HTMLElement>('[role="listbox"]');
    if (!listbox?.id) return;
    const trigger = document.querySelector<HTMLElement>(
        `[role="combobox"][aria-expanded="true"][aria-controls="${CSS.escape(listbox.id)}"]`
    );
    if (!trigger) return;
    const multiple = listbox.getAttribute('aria-multiselectable') === 'true';
    // The closing menu stays in the DOM during its exit animation; never Tab into it.
    const menu = listbox.closest('.MuiModal-root');
    const backwards = event.shiftKey;

    // Tab inside a menu would leave focus nowhere (the menu sits at the end of <body>); MUI's Menu cancels it and
    // closes. Do that here too, after picking, then move from the field like a normal Tab.
    event.preventDefault();
    const pick = isPickable(option);
    if (pick) option.click();
    // Single select: the click already closed the menu, so keep MUI's Menu from calling onClose a second time.
    // A multi-select click only toggles, and a non-pick leaves the menu open: MUI's Menu closes it on this Tab.
    if (pick && !multiple) event.stopPropagation();
    // The closing menu hands focus back to the field; move on once it has.
    window.setTimeout(() => {
        if (!trigger.isConnected) return;
        if (document.activeElement !== trigger) trigger.focus();
        focusNeighbour(trigger, backwards, menu);
    }, 0);
}

export function TabSelectsDropdownOption() {
    useEffect(() => {
        const onFocusOut = (event: FocusEvent) => {
            const input = autocompleteInput(event.target);
            // MUI re-focuses the input after a click inside its list; only really leaving the field starts over.
            const root = input?.closest('.MuiAutocomplete-root');
            if (!input || (event.relatedTarget instanceof Element && root?.contains(event.relatedTarget))) return;
            engaged.delete(input);
        };
        const onPointerDown = (event: PointerEvent) => {
            const root = event.target instanceof Element ? event.target.closest('.MuiAutocomplete-root') : null;
            const input = root?.querySelector('input[role="combobox"]');
            if (input) engaged.add(input);
        };
        const onInput = (event: Event) => {
            const input = autocompleteInput(event.target);
            if (input) engaged.add(input);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
            const input = autocompleteInput(event.target);
            if (event.key === 'Enter' && input && !event.defaultPrevented && !event.shiftKey) {
                handleAutocompleteEnter(event, input);
                return;
            }
            if (event.key !== 'Tab') {
                if (input && !IGNORED_KEYS.has(event.key)) engaged.add(input);
                return;
            }
            if (event.defaultPrevented) return;
            if (input) {
                handleAutocompleteTab(event, input);
                return;
            }
            const target = event.target;
            if (target instanceof HTMLElement && target.getAttribute('role') === 'option' && target.closest('.MuiMenu-list')) {
                handleSelectMenuTab(event, target);
            }
        };
        // Capture phase on document runs before React's own handlers (MUI's Menu closes on Tab).
        document.addEventListener('focusout', onFocusOut, true);
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('input', onInput, true);
        document.addEventListener('keydown', onKeyDown, true);
        return () => {
            document.removeEventListener('focusout', onFocusOut, true);
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('input', onInput, true);
            document.removeEventListener('keydown', onKeyDown, true);
        };
    }, []);

    return null;
}
