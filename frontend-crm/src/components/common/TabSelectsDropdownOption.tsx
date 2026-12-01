'use client';

import { useEffect } from 'react';

/**
 * App-wide keyboard rule: **Tab in an open dropdown picks an option**, like Enter, and focus still moves on.
 * Mounted once in the root layout; renders nothing, so every dropdown (MUI `Autocomplete`, `Select`,
 * `TextField select`) follows it without per-field code. See `.claude/rules/dropdown-keyboard.md`.
 *
 * - **Autocomplete**: Tab (or Shift+Tab) picks the highlighted option, or the top option when none is highlighted.
 *   Only after the user worked the field (typed, used the arrow keys, or clicked it open), so tabbing through a
 *   form never fills anything in. Multi-selects stay in the field after a pick made from typed text, so the next
 *   one can be typed; a second Tab moves on.
 * - **Select menu**: Tab picks the option that has focus in the open menu, closes it and moves to the next field.
 * - Nothing happens when the list is closed, has no options, or the highlighted option is disabled or already
 *   chosen (a click would de-select it in a multi-select).
 *
 * Opt-outs on the `<Autocomplete>` (its extra props land on the root element):
 * - `data-tab-select="free-text"` for fields that also accept typed text (`freeSolo`): Tab picks only an option
 *   the user moved to with the arrow keys; otherwise the typed text stays.
 * - `data-tab-select="off"` to leave Tab alone (e.g. a search box whose options navigate away).
 */

/** Combobox inputs the user worked since they got focus. */
const engaged = new WeakSet<Element>();
/** Combobox inputs whose highlighted option was moved with the arrow keys since they got focus. */
const arrowed = new WeakSet<Element>();

const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End']);
const IGNORED_KEYS = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'Escape', 'CapsLock']);

function autocompleteInput(target: EventTarget | null): HTMLInputElement | null {
    if (!(target instanceof HTMLInputElement) || target.getAttribute('role') !== 'combobox') return null;
    return target.closest('.MuiAutocomplete-root') ? target : null;
}

function tabSelectMode(input: HTMLElement): string | null {
    return input.closest('[data-tab-select]')?.getAttribute('data-tab-select') ?? null;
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
    const mode = tabSelectMode(input);
    if (mode === 'off') return;
    const listboxId = input.getAttribute('aria-controls');
    const listbox = listboxId ? document.getElementById(listboxId) : null;
    if (!listbox) return;

    const activeId = input.getAttribute('aria-activedescendant');
    const highlighted = activeId ? document.getElementById(activeId) : null;
    let option: Element | null;
    if (mode === 'free-text') {
        // Typed text is a valid value here: only an option the user arrowed to replaces it.
        option = arrowed.has(input) ? highlighted : null;
    } else {
        option = highlighted ?? listbox.querySelector('[role="option"]:not([aria-disabled="true"])');
    }
    if (!isPickable(option)) return;

    const typed = input.value.trim() !== '';
    engaged.delete(input);
    arrowed.delete(input);
    // Multi-select picked from typed text: stay so the next value can be typed. Otherwise Tab moves on as usual.
    if (listbox.getAttribute('aria-multiselectable') === 'true' && typed) event.preventDefault();
    // A click runs MUI's own selection (value mapping, multiple, onChange). React re-renders before the browser
    // moves focus, so the blur that follows sees the picked value.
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
            arrowed.delete(input);
        };
        const onPointerDown = (event: PointerEvent) => {
            const root = event.target instanceof Element ? event.target.closest('.MuiAutocomplete-root') : null;
            const input = root?.querySelector('input[role="combobox"]');
            if (input) engaged.add(input);
        };
        const onInput = (event: Event) => {
            const input = autocompleteInput(event.target);
            if (input) {
                engaged.add(input);
                arrowed.delete(input);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
            const input = autocompleteInput(event.target);
            if (event.key !== 'Tab') {
                if (input && !IGNORED_KEYS.has(event.key)) {
                    engaged.add(input);
                    if (NAV_KEYS.has(event.key)) arrowed.add(input);
                }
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
