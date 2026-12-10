import { useEffect, useRef } from 'react';
import { useBuilderEnv } from './builderState';
import { isTyping } from './keyboard';
import { useSelectionActions } from './useSelectionActions';

/**
 * Keys that act on everything selected: Delete, Ctrl + D (duplicate), Ctrl + C / X / V (copy, cut, paste: CRM-411).
 * Not while typing; Ctrl + C is left to the browser while text is marked on the screen.
 */
export function useSelectionKeys(): void {
    const actions = useSelectionActions();
    const { readOnly } = useBuilderEnv();
    const state = useRef({ actions, readOnly });
    useEffect(() => {
        state.current = { actions, readOnly };
    });
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const { actions: act, readOnly: locked } = state.current;
            if (isTyping(e.target) || e.altKey) return;
            const mod = e.ctrlKey || e.metaKey;
            const key = e.key.toLowerCase();
            if (mod && key === 'c' && !e.shiftKey) {
                if (!window.getSelection()?.toString() && act.copy()) e.preventDefault();
            } else if (locked) {
                return;
            } else if (mod && key === 'v' && !e.shiftKey) {
                if (act.paste()) e.preventDefault();
            } else if (act.count === 0) {
                return;
            } else if (mod && key === 'x' && !e.shiftKey) {
                e.preventDefault();
                act.cut();
            } else if (mod && key === 'd') {
                e.preventDefault();
                act.duplicate();
            } else if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) {
                e.preventDefault();
                act.remove();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
}
