'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer } from 'react';
import { produce } from 'immer';
import { lockViolation, type BlockFactoryInput, type PdfDocument, type RenderOptions, type SavedItemContent } from '@/lib/pdf-document';
import type { PdfFieldRegistry, PdfModule, PdfRenderContext } from '@/types/pdfTemplate.types';
import { selectionExists, toggledSelection, type Selection } from './docOps';

/**
 * Builder state: the document being edited, the canvas selection, and undo / redo history. Edits go through
 * immer, so untouched sections / blocks keep their identity and memoised canvas views don't re-render.
 */

/** Left panel tabs. Layers stays open while items are selected (on the page or in its outline); the other two follow the selection. */
export type PanelTab = 'contents' | 'layers' | 'styling';

/** The tab after a selection change that would open `wanted`: the Layers outline is never closed by selecting. */
const tabAfter = (current: PanelTab, wanted: PanelTab): PanelTab => (current === 'layers' ? 'layers' : wanted);

/**
 * The part of the selected block being worked on: a Line items column (`key` = column key, CRM-370) or a Table cell
 * (`key` = cell id, CRM-372). Highlighted on the page and open in the panel.
 */
export interface FocusedItem {
    blockId: string;
    key: string;
}

interface State {
    doc: PdfDocument;
    selection: Selection | null;
    /** The other sections or blocks selected with it (Shift / Ctrl + click, CRM-411); empty with nothing or one item selected. */
    also: Selection[];
    /** Block whose text is being edited inline (TipTap). */
    editingBlockId: string | null;
    focusedItem: FocusedItem | null;
    panelTab: PanelTab;
    past: PdfDocument[];
    future: PdfDocument[];
    lastEdit: { key: string; at: number } | null;
    /** The last edit refused because it changed a locked part (CRM-430): its name, and a count so a repeat shows again. */
    refused: { name: string; count: number } | null;
}

type Action =
    | { type: 'reset'; doc: PdfDocument }
    | { type: 'edit'; recipe: (draft: PdfDocument) => void; coalesceKey?: string; select?: Selection | null; also?: Selection[] }
    | { type: 'select'; selection: Selection | null; also?: Selection[] }
    | { type: 'toggleSelect'; selection: Selection }
    | { type: 'editText'; blockId: string | null }
    | { type: 'focusItem'; blockId: string; key: string | null }
    | { type: 'panelTab'; tab: PanelTab }
    | { type: 'undo' }
    | { type: 'redo' };

const HISTORY_LIMIT = 100;
/** Edits with the same key within this window (typing, dragging a slider) share one undo step. */
const COALESCE_MS = 1000;

function keepSelection(doc: PdfDocument, selection: Selection | null): Selection | null {
    return selectionExists(doc, selection) ? selection : null;
}

const NONE: Selection[] = [];

/** The items selected with the selection that are still in the document (none without a selection). */
function keepAlso(doc: PdfDocument, selection: Selection | null, also: Selection[]): Selection[] {
    if (!selection || also.length === 0) return NONE;
    const kept = also.filter((item) => selectionExists(doc, item));
    return kept.length === also.length ? also : kept;
}

/** A focused column / cell belongs to the selected block: it goes when another item is selected. */
const keepFocus = (focus: FocusedItem | null, selection: Selection | null): FocusedItem | null =>
    focus && selection?.kind === 'block' && selection.id === focus.blockId ? focus : null;

function reducer(state: State, action: Action): State {
    switch (action.type) {
        case 'reset':
            return { ...state, doc: action.doc, selection: null, also: NONE, editingBlockId: null, focusedItem: null, panelTab: 'contents', past: [], future: [], lastEdit: null };
        case 'edit': {
            const next = produce(state.doc, action.recipe);
            // Locked parts survive every edit unchanged (CRM-430): whatever tool made it, the edit is dropped.
            const lockedName = lockViolation(state.doc, next);
            if (lockedName !== null) return { ...state, refused: { name: lockedName, count: (state.refused?.count ?? 0) + 1 } };
            const selection = action.select !== undefined ? action.select : keepSelection(next, state.selection);
            const also = action.select !== undefined ? ((selection && action.also) || NONE) : keepAlso(next, selection, state.also);
            if (next === state.doc) return action.select !== undefined ? { ...state, selection, also, focusedItem: keepFocus(state.focusedItem, selection), panelTab: selection ? tabAfter(state.panelTab, 'styling') : state.panelTab } : state;
            const now = Date.now();
            const coalesce = Boolean(action.coalesceKey && state.lastEdit && state.lastEdit.key === action.coalesceKey && now - state.lastEdit.at < COALESCE_MS);
            return {
                ...state,
                doc: next,
                selection,
                also,
                focusedItem: keepFocus(state.focusedItem, selection),
                // Back to Contents only when this edit removed the selected item. A document-level edit (page margins,
                // theme, company details) has no selection and must leave the Styling tab open (CRM-332).
                panelTab: action.select ? tabAfter(state.panelTab, 'styling') : state.selection && !selection ? tabAfter(state.panelTab, 'contents') : state.panelTab,
                past: coalesce ? state.past : [...state.past, state.doc].slice(-HISTORY_LIMIT),
                future: [],
                lastEdit: action.coalesceKey ? { key: action.coalesceKey, at: now } : null,
            };
        }
        case 'toggleSelect': {
            const next = toggledSelection(state.doc, state.selection, state.also, action.selection);
            return {
                ...state,
                ...next,
                focusedItem: keepFocus(state.focusedItem, next.also.length ? null : next.selection),
                editingBlockId: null,
                panelTab: tabAfter(state.panelTab, next.selection ? 'styling' : 'contents'),
            };
        }
        case 'select':
            if (state.selection?.kind === action.selection?.kind && state.selection?.id === action.selection?.id && state.also.length === 0 && !action.also?.length) return state;
            return {
                ...state,
                selection: action.selection,
                also: (action.selection && action.also) || NONE,
                focusedItem: keepFocus(state.focusedItem, action.selection),
                editingBlockId: action.selection?.kind === 'block' && action.selection.id === state.editingBlockId ? state.editingBlockId : null,
                panelTab: tabAfter(state.panelTab, action.selection ? 'styling' : 'contents'),
            };
        case 'editText':
            return { ...state, editingBlockId: action.blockId, ...(action.blockId ? { selection: { kind: 'block', id: action.blockId } as Selection, also: NONE, panelTab: tabAfter(state.panelTab, 'styling') } : {}) };
        case 'focusItem': {
            const selection: Selection = { kind: 'block', id: action.blockId };
            const sameBlock = state.selection?.kind === 'block' && state.selection.id === action.blockId;
            return {
                ...state,
                selection: sameBlock ? state.selection : selection,
                also: NONE,
                editingBlockId: sameBlock ? state.editingBlockId : null,
                focusedItem: action.key ? { blockId: action.blockId, key: action.key } : null,
                panelTab: tabAfter(state.panelTab, 'styling'),
            };
        }
        case 'panelTab':
            return { ...state, panelTab: action.tab };
        case 'undo': {
            const previous = state.past[state.past.length - 1];
            if (!previous) return state;
            const selection = keepSelection(previous, state.selection);
            return { ...state, doc: previous, past: state.past.slice(0, -1), future: [state.doc, ...state.future], selection, also: keepAlso(previous, selection, state.also), focusedItem: keepFocus(state.focusedItem, selection), editingBlockId: null, lastEdit: null };
        }
        case 'redo': {
            const next = state.future[0];
            if (!next) return state;
            const selection = keepSelection(next, state.selection);
            return { ...state, doc: next, past: [...state.past, state.doc], future: state.future.slice(1), selection, also: keepAlso(next, selection, state.also), focusedItem: keepFocus(state.focusedItem, selection), editingBlockId: null, lastEdit: null };
        }
        default:
            return state;
    }
}

export interface BuilderApi {
    doc: PdfDocument;
    selection: Selection | null;
    /** The other sections or blocks selected with the selection; empty unless several are selected. */
    also: readonly Selection[];
    editingBlockId: string | null;
    focusedItem: FocusedItem | null;
    panelTab: PanelTab;
    canUndo: boolean;
    canRedo: boolean;
    edit: (recipe: (draft: PdfDocument) => void, options?: { coalesceKey?: string; select?: Selection | null; also?: Selection[] }) => void;
    select: (selection: Selection | null, also?: Selection[]) => void;
    /** Shift / Ctrl + click: adds the section or block to the selection, or takes it out. */
    toggleSelect: (selection: Selection) => void;
    setEditingBlock: (blockId: string | null) => void;
    /** Selects the block and works on one of its columns / cells (null: none). */
    focusItem: (blockId: string, key: string | null) => void;
    setPanelTab: (tab: PanelTab) => void;
    undo: () => void;
    redo: () => void;
    reset: (doc: PdfDocument) => void;
}

/** Read-mostly facts the builder components need (not part of undo history). */
export interface BuilderEnv {
    module: PdfModule;
    /** The template being edited (none while a new one is unsaved): "Update everywhere" leaves it to this builder. */
    templateId?: string;
    registry: PdfFieldRegistry;
    /** What the module's new blocks are made from (its line-item columns and record fields). */
    factory: BlockFactoryInput;
    /** Record / sample context with the document's company details applied. */
    context: PdfRenderContext;
    renderOptions: RenderOptions;
    readOnly: boolean;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
    /** Opens the "Save to library" dialog for a section / block. */
    saveToLibrary: (content: SavedItemContent, suggestedName: string) => void;
}

const BuilderContext = createContext<BuilderApi | null>(null);
const EnvContext = createContext<BuilderEnv | null>(null);

/**
 * Company details in the canvas come from the document's theme (the server does the same when printing), except where
 * the record's Issuing Company is one of the companies of Admin › Company Details: its filled details win (CRM-195).
 */
export function contextWithTheme(base: PdfRenderContext, theme: PdfDocument['theme']): PdfRenderContext {
    const company = (base.company && typeof base.company === 'object' ? base.company : {}) as Record<string, unknown>;
    const record = (base.record && typeof base.record === 'object' ? base.record : {}) as Record<string, unknown>;
    const fromDetails = company.fromCompanyDetails === true;
    const issuer = (key: string) => (fromDetails && typeof company[key] === 'string' ? (company[key] as string) : '');
    return {
        ...base,
        company: {
            ...company,
            companyName: issuer('companyName') || theme.companyName || (typeof record.issuingCompany === 'string' ? record.issuingCompany : ''),
            companyAddress: issuer('companyAddress') || theme.companyAddress,
            companyPhone: issuer('companyPhone') || theme.companyPhone,
            companyEmail: issuer('companyEmail') || theme.companyEmail,
            companyGstNumber: issuer('companyGstNumber') || theme.companyGstNumber,
            companyWebsite: issuer('companyWebsite') || theme.companyWebsite,
        },
    };
}

export function BuilderProvider({
    initialDoc,
    env: envInput,
    baseContext,
    children,
}: {
    initialDoc: PdfDocument;
    env: Omit<BuilderEnv, 'context'>;
    /** Record / sample context from the API (company details are taken from the document). */
    baseContext: PdfRenderContext;
    children: React.ReactNode;
}) {
    const [state, dispatch] = useReducer(reducer, undefined, () => ({
        doc: initialDoc,
        selection: null,
        also: NONE,
        editingBlockId: null,
        focusedItem: null,
        panelTab: 'contents' as PanelTab,
        past: [],
        future: [],
        lastEdit: null,
        refused: null,
    }));

    // Said once per refused edit (the builder's notify is a stable callback).
    const { notify } = envInput;
    useEffect(() => {
        if (state.refused) notify(`"${state.refused.name}" is locked. Unlock it to change it.`, 'warning');
    }, [state.refused, notify]);

    const edit = useCallback<BuilderApi['edit']>((recipe, options = {}) => dispatch({ type: 'edit', recipe, ...options }), []);
    const select = useCallback((selection: Selection | null, also?: Selection[]) => dispatch({ type: 'select', selection, also }), []);
    const toggleSelect = useCallback((selection: Selection) => dispatch({ type: 'toggleSelect', selection }), []);
    const setEditingBlock = useCallback((blockId: string | null) => dispatch({ type: 'editText', blockId }), []);
    const focusItem = useCallback((blockId: string, key: string | null) => dispatch({ type: 'focusItem', blockId, key }), []);
    const setPanelTab = useCallback((tab: PanelTab) => dispatch({ type: 'panelTab', tab }), []);
    const undo = useCallback(() => dispatch({ type: 'undo' }), []);
    const redo = useCallback(() => dispatch({ type: 'redo' }), []);
    const reset = useCallback((doc: PdfDocument) => dispatch({ type: 'reset', doc }), []);

    const api = useMemo<BuilderApi>(
        () => ({
            doc: state.doc,
            selection: state.selection,
            also: state.also,
            editingBlockId: state.editingBlockId,
            focusedItem: state.focusedItem,
            panelTab: state.panelTab,
            canUndo: state.past.length > 0,
            canRedo: state.future.length > 0,
            edit,
            select,
            toggleSelect,
            setEditingBlock,
            focusItem,
            setPanelTab,
            undo,
            redo,
            reset,
        }),
        [state, edit, select, toggleSelect, setEditingBlock, focusItem, setPanelTab, undo, redo, reset],
    );

    const theme = state.doc.theme;
    const context = useMemo(() => contextWithTheme(baseContext, theme), [baseContext, theme]);
    const env = useMemo<BuilderEnv>(() => ({ ...envInput, context }), [envInput, context]);

    return (
        <EnvContext.Provider value={env}>
            <BuilderContext.Provider value={api}>{children}</BuilderContext.Provider>
        </EnvContext.Provider>
    );
}

export function useBuilder(): BuilderApi {
    const api = useContext(BuilderContext);
    if (!api) throw new Error('useBuilder must be used inside BuilderProvider');
    return api;
}

export function useBuilderEnv(): BuilderEnv {
    const env = useContext(EnvContext);
    if (!env) throw new Error('useBuilderEnv must be used inside BuilderProvider');
    return env;
}
