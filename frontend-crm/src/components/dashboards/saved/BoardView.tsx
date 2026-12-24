'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import AddIcon from '@mui/icons-material/Add';
import DashboardCustomizeOutlinedIcon from '@mui/icons-material/DashboardCustomizeOutlined';
import { Box, Button, useMediaQuery, useTheme } from '@mui/material';
import { UnsavedChangesModal } from '@/components/common/UnsavedChangesModal';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useScreen } from '@/hooks/queries/useDashboardScreens';
import { useSavedDashboard, useSaveWidgets } from '@/hooks/queries/useDashboards';
import { useFormDraftGuard } from '@/hooks/useFormDraftGuard';
import { ApiClientError } from '@/services/apiClient';
import { MAX_WIDGETS, type DashboardDto, type DashboardFilters, type WidgetDto } from '@/types/dashboard.types';
import type { ScreenKey } from '@/types/dashboardScreens.types';
import { dash, surface } from '../kit/dash';
import { failureText } from '../kit/failureText';
import { GAP } from '../kit/Layout';
import { EmptyNote, FailNote } from '../kit/States';
import { useDesk } from '../records/desk';
import { cellsOf, put, putBack, resize, takenFrom, without, type Taken } from './board/arrange';
import { ArrangeBar } from './board/ArrangeBar';
import { Board } from './board/Board';
import { NewerQuestion } from './board/BoardQuestions';
import { newWidgetId } from './board/reportOptions';
import { UndoNote } from './board/UndoNote';
import { stored, useDraft } from './board/useDraft';
import { screenOf, tabInput } from './dashlet/asks';
import type { DashletActions } from './dashlet/DashletTools';
import { hides } from './dashlet/hides';
import { PicksProvider } from './dashlet/picks';
import { startOf } from './dashlet/time';
import { ResetDialog } from './dialogs/ConfirmDialogs';
import { NAME_MAX } from './dialogs/DetailsFields';
import { useNewDashlet } from './edit/newDashlet';
import { TabEmpty } from './TabStates';
import { shownBoard, widgetName } from './widgetFace';

// Both are only needed once somebody changes something.
const WidgetLibrary = dynamic(() => import('./board/WidgetLibrary').then((m) => m.WidgetLibrary), { ssr: false });
const DashletEditor = dynamic(() => import('./edit/DashletEditor').then((m) => m.DashletEditor), { ssr: false });

export interface BoardViewProps {
    board: DashboardDto;
    /** The people and period of the page; null while it isn't known yet whom the viewer may pick. */
    page: DashboardFilters | null;
    /** What the page has a picker for. */
    picks: { people: boolean; period: boolean };
    /** Its dashlets are being arranged: its own Save / Cancel bar shows in place of the page's header. */
    arranging: boolean;
    onArranging: (on: boolean) => void;
    /** The library is open, while the board isn't arranged. */
    adding: boolean;
    onAdding: (on: boolean) => void;
}

/** The dashlet being set up. */
interface Editing {
    id: string;
    /** It was made a moment ago: nothing of it stays when it is cancelled. */
    isNew: boolean;
    /** What it was before. */
    before: WidgetDto;
}

/** How long a card that just came stays tinted. */
const LANDED_MS = 1_400;
const NONE: readonly string[] = [];
const NOBODY: ReadonlySet<string> = new Set();
const FULL = `A dashboard holds ${MAX_WIDGETS} dashlets at most.`;
/** What the name of a duplicate ends in. */
const COPY = ' copy';

/**
 * A board of dashlets: a built-in tab or a dashboard somebody put together. Each dashlet is refreshed, set up, copied and
 * taken off where it stands, and that is kept at once: on the dashboard itself for whoever may change it, on a version of
 * their own for anybody else. Moving many of them about is arranging, which is saved or cancelled as a whole.
 */
export function BoardView({ board, page, picks, arranging, onArranging, adding, onAdding }: BoardViewProps) {
    const { id, canEdit } = board;
    const tab = board.scope === 'screen';
    const desk = useDesk();
    const wide = useMediaQuery(useTheme().breakpoints.up('lg'));
    const { refetch } = useSavedDashboard(tab ? null : id);
    const save = useSaveWidgets(board);
    const newDashlet = useNewDashlet();

    const draft = useDraft(useMemo(() => shownBoard(board), [board]));
    const { widgets } = draft;
    const [editing, setEditing] = useState<Editing | null>(null);
    const [error, setError] = useState<string | null>(null);
    /** Null: nobody opened or closed it yet. Over an empty board that is arranged it opens by itself. */
    const [library, setLibrary] = useState<boolean | null>(null);
    const [question, setQuestion] = useState<'reset' | 'newer' | null>(null);
    const [landed, setLanded] = useState(NONE);
    /** Taken off one by one while the board is looked at. */
    const [removed, setRemoved] = useState<readonly Taken<WidgetDto>[]>([]);
    const [byKey, setByKey] = useState(false);
    const addButton = useRef<HTMLButtonElement>(null);
    const place = useRef<HTMLDivElement>(null);

    const saving = save.isPending && (arranging || editing !== null);
    const edited = editing && widgets.find((widget) => widget.id === editing.id);
    const libraryOpen = !edited && (arranging ? (library ?? widgets.length === 0) : adding);
    const beside = (libraryOpen || Boolean(edited)) && wide;
    // Behind a library that lies over the board nobody would see a card land: it waits until that is closed.
    const landing = libraryOpen && !beside ? NONE : landed;
    useEffect(() => {
        if (!landing.length) return;
        const timer = setTimeout(() => setLanded(NONE), LANDED_MS);
        return () => clearTimeout(timer);
    }, [landing]);

    // ── A built-in tab ───────────────────────────────────────────────────────
    const key = tab ? (id as ScreenKey) : null;
    const input = key && page ? tabInput(key, page) : null;
    /** The dashlets that ask for just what the tab does: its answer tells which of them have nothing to say. What somebody set up themselves always shows. */
    const plain = input ? widgets.filter((widget) => JSON.stringify(screenOf(widget, page)) === JSON.stringify({ screen: key, input })) : [];
    const answer = useScreen(key ?? 'today', plain.length ? input : null);
    const hidden = arranging || !answer.data ? NOBODY : new Set(plain.filter((widget) => widget.id !== editing?.id && hides(widget, answer.data)).map((widget) => widget.id));

    // ── Kept at once ─────────────────────────────────────────────────────────
    const refused = (failure: unknown) => {
        if (failure instanceof ApiClientError && failure.status === 409) setQuestion('newer');
        else desk.say(failureText(failure, 'Couldn’t save it. Try again.'), true);
    };
    const keep = (next: readonly WidgetDto[]) => save.mutate(next, { onError: refused });
    const add = (made: WidgetDto) => {
        if (widgets.length >= MAX_WIDGETS) return desk.say(FULL, true);
        const widget = { ...made, ...startOf(made, picks.period) };
        setLanded([...landed, widget.id]);
        if (arranging) draft.add(widget);
        else keep([...widgets, widget]);
    };
    const edit = (widget: WidgetDto, isNew = false) => {
        setError(null);
        setEditing({ id: widget.id, isNew, before: widget });
    };
    /** The dashlet whose Move was picked: arranging starts with the focus on its grip, so that Alt and an arrow key move it. */
    const grab = useRef<string | null>(null);
    useEffect(() => {
        const card = grab.current;
        grab.current = null;
        if (arranging && card) place.current?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(card)}"] [data-grip]`)?.focus({ preventScroll: true });
    }, [arranging]);
    const actionsOf = (widget: WidgetDto): DashletActions | null => {
        // Set by the admin for everyone in the role; and one thing at a time.
        if (editing || (widget.locked && !canEdit)) return null;
        return {
            onEdit: () => {
                onAdding(false);
                edit(widget);
            },
            onSet: (part) => keep(widgets.map((other) => (other.id === widget.id ? { ...other, ...part } : other))),
            onResize: (size) => keep(resize(widgets, widget.id, size)),
            onDuplicate: () => {
                if (widgets.length >= MAX_WIDGETS) return desk.say(FULL, true);
                const copy: WidgetDto = { ...widget, id: newWidgetId(), title: `${widgetName(widget).slice(0, NAME_MAX - COPY.length).trimEnd()}${COPY}`, locked: false };
                const cells = cellsOf(widgets);
                const at = cells.findIndex((cell) => cell.widgets.some((other) => other.id === widget.id));
                keep(put(widgets, copy, { at: cells.slice(0, at + 1).reduce((sum, cell) => sum + cell.widgets.length, 0), under: false }));
                setLanded([copy.id]);
            },
            onMove: () => {
                grab.current = widget.id;
                onArranging(true);
                setLanded([widget.id]);
            },
            onRemove: (key) => {
                const taken = takenFrom(widgets, widget.id);
                if (!taken) return;
                setRemoved([...removed, taken]);
                setByKey(key);
                keep(without(widgets, widget.id));
            },
        };
    };

    // ── Arranged, or set up ──────────────────────────────────────────────────
    const stop = () => {
        draft.drop();
        setEditing(null);
        setError(null);
        setLibrary(null);
        setQuestion(null);
        setLanded(NONE);
        if (arranging) onArranging(false);
    };
    const busy = arranging || editing !== null;
    /** Where the keyboard goes on once it is over: on the tools of the dashlet that was set up, else on the board. */
    const back = useRef<{ card: string | null } | null>(null);
    useEffect(() => {
        if (busy) back.current = { card: editing?.id ?? null };
        else if (back.current && !saving) {
            const { card } = back.current;
            back.current = null;
            const tools = card ? Array.from(place.current?.querySelectorAll<HTMLElement>(`[data-cell="${CSS.escape(card)}"] [data-press] button`) ?? []).filter((tool) => tool.offsetParent) : [];
            (tools.find((tool) => tool.ariaLabel?.startsWith('Edit')) ?? tools.at(-1) ?? place.current)?.focus({ preventScroll: true });
        }
    }, [busy, editing?.id, saving]);
    const guard = useFormDraftGuard({ isDirty: draft.dirty, enabled: busy, onDiscard: stop });

    const saveAll = async () => {
        try {
            await save.mutateAsync(widgets);
            stop();
            desk.say(canEdit ? 'Dashboard saved' : 'Your version is saved');
        } catch (failure) {
            refused(failure);
        }
    };
    const saveOne = async () => {
        // While the board is arranged, the dashlet is a part of what its bar saves.
        if (arranging) return setEditing(null);
        setError(null);
        try {
            await save.mutateAsync(widgets);
            const [name, isNew] = [edited && widgetName(edited), editing?.isNew];
            draft.drop();
            setEditing(null);
            desk.say(isNew ? `Added ${name}` : `Saved ${name}`);
        } catch (failure) {
            if (failure instanceof ApiClientError && failure.status === 409) setQuestion('newer');
            else setError(failureText(failure, 'Couldn’t save it. Try again.'));
        }
    };
    const cancelOne = () => {
        if (!editing) return;
        if (!arranging) draft.drop();
        else if (editing.isNew) draft.order(without(widgets, editing.id));
        else draft.edit(editing.id, editing.before);
        setEditing(null);
        setError(null);
    };
    const startNew = () => {
        if (widgets.length >= MAX_WIDGETS) return desk.say(FULL, true);
        const made = newDashlet();
        if (!made) return;
        const widget = { ...made, ...startOf(made, picks.period) };
        draft.add(widget);
        setLanded([widget.id]);
        setLibrary(false);
        onAdding(false);
        edit(widget, true);
    };
    const closeLibrary = useCallback(() => {
        setLibrary(false);
        onAdding(false);
        addButton.current?.focus({ preventScroll: true });
    }, [onAdding]);

    const gone = arranging ? draft.removed : removed.map(({ widget }) => widget);
    return (
        // The page gives the panel beside it its room, and leaves out what can't be done meanwhile.
        <Box data-beside={beside || undefined} data-editing={editing ? true : undefined} sx={{ display: 'flex', flexDirection: 'column', gap: GAP, minWidth: 0 }}>
            {arranging && (
                <ArrangeBar
                    dashboard={board}
                    count={widgets.length}
                    dirty={draft.dirty}
                    saving={saving}
                    onSave={() => void saveAll()}
                    onCancel={() => guard.confirmDiscard(stop)}
                    onReset={() => setQuestion('reset')}
                    adding={libraryOpen}
                    onAdd={() => {
                        setEditing(null);
                        setLibrary(!libraryOpen);
                    }}
                    addButton={addButton}
                />
            )}
            <Box ref={place} role="region" aria-label={board.name} tabIndex={-1} inert={saving && arranging} sx={{ outline: 'none', minWidth: 0 }}>
                {answer.data?.empty && !board.personalized && !busy ? (
                    <TabEmpty tab={key!} />
                ) : answer.error && !answer.data && !board.personalized && !busy ? (
                    <FailNote onRetry={() => void answer.refetch()}>{failureText(answer.error, 'Couldn’t read these numbers.')}</FailNote>
                ) : widgets.length > 0 ? (
                    <PicksProvider>
                        <Board
                            widgets={widgets}
                            page={page}
                            tab={tab}
                            hidden={hidden}
                            landed={landing}
                            editing={editing?.id ?? null}
                            actionsOf={actionsOf}
                            arranging={
                                arranging
                                    ? {
                                          locks: !canEdit ? 'obey' : board.scope === 'role' ? 'set' : 'none',
                                          onOrder: draft.order,
                                          onResize: draft.resize,
                                          onLock: (widget, locked) => draft.edit(widget, { locked }),
                                          onEdit: (widget) => {
                                              const picked = widgets.find((other) => other.id === widget);
                                              setLibrary(false);
                                              if (picked) edit(picked);
                                          },
                                          onRemove: (widget, key) => {
                                              if (editing?.id === widget) setEditing(null);
                                              draft.remove(widget);
                                              setByKey(key);
                                          },
                                      }
                                    : null
                            }
                        />
                    </PicksProvider>
                ) : (
                    <Box sx={{ ...surface, display: 'flex', minHeight: 320, ...(arranging || libraryOpen ? { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: dash.lineStrong, boxShadow: 'none' } : {}) }}>
                        <EmptyNote Icon={DashboardCustomizeOutlinedIcon} title="Your own figures, charts and lists, side by side">
                            {!libraryOpen && (
                                <Button variant="contained" startIcon={<AddIcon sx={{ fontSize: 18 }} />} onClick={() => (arranging ? setLibrary(true) : onAdding(true))} sx={{ ...primaryButtonSx, minHeight: 40 }}>
                                    Add dashlets
                                </Button>
                            )}
                        </EmptyNote>
                    </Box>
                )}
            </Box>
            {libraryOpen && <WidgetLibrary widgets={widgets} docked={beside} onAdd={add} onNew={startNew} onClose={closeLibrary} />}
            {edited && editing && (
                <DashletEditor
                    key={editing.id}
                    widget={edited}
                    isNew={editing.isNew}
                    forRole={board.scope === 'role' && canEdit}
                    page={page}
                    picks={picks}
                    docked={beside}
                    dirty={editing.isNew || stored([edited]) !== stored([editing.before])}
                    saving={saving}
                    error={error}
                    saveLabel={arranging ? 'Done' : 'Save'}
                    onChange={(part) => draft.edit(edited.id, part)}
                    onSave={() => void saveOne()}
                    onCancel={cancelOne}
                />
            )}
            <UndoNote
                removed={gone}
                byKey={byKey}
                onUndo={() => {
                    setLanded(gone.map((widget) => widget.id));
                    if (arranging) return draft.undo();
                    keep(removed.reduceRight(putBack, [...widgets]));
                    setRemoved([]);
                }}
                onGone={() => (arranging ? draft.forget() : setRemoved([]))}
            />
            {question === 'reset' && <ResetDialog dashboard={board} onReset={stop} onClose={() => setQuestion(null)} />}
            {question === 'newer' && (
                <NewerQuestion
                    onLoad={async () => {
                        await refetch({ throwOnError: true });
                        draft.drop();
                        setEditing(null);
                        setQuestion(null);
                    }}
                    onClose={() => setQuestion(null)}
                />
            )}
            <UnsavedChangesModal open={guard.discardModalOpen} onKeepEditing={guard.handleKeepEditing} onDiscardAndLeave={guard.handleDiscardAndLeave} />
        </Box>
    );
}
