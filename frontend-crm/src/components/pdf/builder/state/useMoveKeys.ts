import { useEffect, useRef } from 'react';
import { produce } from 'immer';
import { scrollCanvasTo } from '../canvas/canvasDom';
import { useBuilder, useBuilderEnv } from './builderState';
import { moveSelectedByKey, type KeyMove, type MoveKey } from './docOps';
import { selectionLock } from './useSelectionActions';
import { isTyping } from './keyboard';

const MOVE_KEYS: Record<string, MoveKey> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/**
 * Alt + arrow keys move the selected section, column or block: the keyboard way of dragging it (CRM-405). Not while
 * typing, not with a table cell or line-items heading picked (there the keys move that row or column), and not when locked.
 */
export function useMoveKeys(): void {
    const { doc, selection, also, focusedItem, edit } = useBuilder();
    const { readOnly, notify } = useBuilderEnv();
    const state = useRef({ doc, selection, also, focusedItem, edit, readOnly, notify });
    useEffect(() => {
        state.current = { doc, selection, also, focusedItem, edit, readOnly, notify };
    });
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const s = state.current;
            const key = MOVE_KEYS[e.key] as MoveKey | undefined;
            const selected = s.selection;
            if (!key || !e.altKey || e.ctrlKey || e.metaKey || !selected || s.focusedItem || s.readOnly || isTyping(e.target)) return;
            e.preventDefault();
            if (s.also.length > 0) {
                s.notify('The arrow keys move one item at a time. Drag to move everything selected together.', 'info');
                return;
            }
            // A locked part stays where it is (CRM-430), as it can't be dragged either.
            if (selectionLock(s.doc, [selected])) {
                s.notify('It is locked. Unlock it to move it.', 'info');
                return;
            }
            // Tried on a copy first: what the move did (or why it couldn't) is told now, the edit itself is applied later.
            let move: KeyMove = { moved: false };
            produce(s.doc, (d) => {
                move = moveSelectedByKey(d, selected, key);
            });
            if (move.note) s.notify(move.note, move.moved ? 'info' : 'warning');
            if (!move.moved) return;
            s.edit((d) => void moveSelectedByKey(d, selected, key));
            requestAnimationFrame(() => scrollCanvasTo(selected));
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
}
