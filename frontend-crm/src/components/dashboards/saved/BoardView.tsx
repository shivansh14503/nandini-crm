'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import AddIcon from '@mui/icons-material/Add';
import DashboardCustomizeOutlinedIcon from '@mui/icons-material/DashboardCustomizeOutlined';
import { Box, Button, useMediaQuery, useTheme } from '@mui/material';
import { UnsavedChangesModal } from '@/components/common/UnsavedChangesModal';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useScreen } from '@/hooks/queries/useDashboardScreens';
import { useBoardChanges, type BoardChange } from '@/hooks/queries/useDashboards';
import { useFormDraftGuard } from '@/hooks/useFormDraftGuard';
import { ApiClientError } from '@/services/apiClient';
import { MAX_WIDGETS, type DashboardDto, type DashboardFilters, type WidgetDto } from '@/types/dashboard.types';
import type { ScreenKey } from '@/types/dashboardScreens.types';
import { dash, surface } from '../kit/dash';
import { failureText } from '../kit/failureText';
import { GAP } from '../kit/Layout';
import { EmptyNote, FailNote } from '../kit/States';
import { useDesk } from '../records/desk';
import { atEnd, besideOf, putBack, resize, takenFrom, without, withOne, type Taken } from './board/arrange';
import { ArrangeBar } from './board/ArrangeBar';
import { Board, toolOf } from './board/Board';
import { NewerQuestion } from './board/BoardQuestions';
import { ROOMY } from './board/panelWidth';
import { newWidgetId } from './board/reportOptions';
import { UndoNote } from './board/UndoNote';
import { stored, useDraft } from './board/useDraft';
import { screenOf, tabInput } from './dashlet/asks';
import type { DashletActions } from './dashlet/DashletTools';
import { PicksProvider } from './dashlet/picks';
import { startOf } from './dashlet/time';
import { ResetDialog } from './dialogs/ConfirmDialogs';
import { NAME_MAX } from './dialogs/DetailsFields';
import { useNewDashlet } from './edit/newDashlet';
import { keepShape, shapeBefore, shapeOf, type TabShape } from './tabShape';
import { TabEmpty } from './TabStates';
import { useNothingRead } from './useNothingRead';
import { cameWithTab, evenedBoard, shownBoard, widgetName } from './widgetFace';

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
    const { canEdit } = board;
    const key = board.scope === 'screen' ? (board.id as ScreenKey) : null;
    const desk = useDesk();
    const docks = useMediaQuery(useTheme().breakpoints.up('md'));
    const roomy = useMediaQuery(ROOMY);

    // ── What a built-in tab has nothing to say on ────────────────────────────
    const [before] = useState(() => (key ? shapeBefore(key) : null));
    const input = key && page ? tabInput(key, page) : null;
    /** They ask for just what the tab does: its answer tells which of them have nothing to say. */
    const plain = (widgets: readonly WidgetDto[]) => (input ? widgets.filter((widget) => cameWithTab(widget) && JSON.stringify(screenOf(widget, page)) === JSON.stringify({ screen: key, input })) : []);
    const kept = useMemo(() => shownBoard(board), [board]);
    const asked = plain(kept.widgets);
    const answer = useScreen(key ?? 'today', asked.length ? input : null);
    // As text, so that an answer that says the same draws nothing anew.
    const known = JSON.stringify(answer.data ? shapeOf(asked, answer.data) : before);
    const shape = useMemo(() => JSON.parse(known) as TabShape | null, [known]);
    const answered = Boolean(answer.data);
    useEffect(() => {
        if (key && answered && shape) keepShape(key, shape);
    }, [key, answered, shape]);

    const view = useCallback((on: DashboardDto) => (shape ? evenedBoard(shownBoard(on), shape) : shownBoard(on)), [shape]);
    const changes = useBoardChanges(board, view);
    const newDashlet = useNewDashlet();
    const draft = useDraft(changes.shown);
    const { widgets } = draft;
    const [editing, setEditing] = useState<Editing | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** Null: nobody opened or closed it yet. Over an empty board that is arranged it opens by itself. */
    const [library, setLibrary] = useState<boolean | null>(null);
    const [question, setQuestion] = useState<'reset' | 'newer' | null>(null);
    const [landed, setLanded] = useState(NONE);
    /** Taken off one by one while the board is looked at. */
    const [removed, setRemoved] = useState<readonly Taken<WidgetDto>[]>([]);
    const [wasArranging, setWasArranging] = useState(arranging);
    if (wasArranging !== arranging) {
        setWasArranging(arranging);
        setRemoved([]);
    }
    const [byKey, setByKey] = useState(false);
    const addButton = useRef<HTMLButtonElement>(null);
    const place = useRef<HTMLDivElement>(null);

    const hidden = arranging || !shape ? NOBODY : new Set((answered ? plain(widgets) : widgets).filter(({ id }) => shape.hidden.includes(id) && id !== editing?.id).map(({ id }) => id));
    const nothingRead = useNothingRead(widgets, page);
    const personalized = board.personalized || changes.saving;

    const edited = editing && widgets.find((widget) => widget.id === editing.id);
    const libraryOpen = !edited && (arranging ? (library ?? widgets.length === 0) : adding);
    const beside = (libraryOpen || Boolean(edited)) && docks;
    // Behind a library that lies over the board nobody would see a card land: it waits until that is closed.
    const landing = libraryOpen && !beside ? NONE : landed;
    useEffect(() => {
        if (!landing.length) return;
        const timer = setTimeout(() => setLanded(NONE), LANDED_MS);
        return () => clearTimeout(timer);
    }, [landing]);

    // ── Kept at once ─────────────────────────────────────────────────────────
    /** Makes a change where the board stands; false when it couldn't be kept, which is said here. What changes nothing isn't sent. */
    const keep = async (change: BoardChange): Promise<boolean> => {
        if (stored(change(widgets)) === stored(widgets)) return true;
        const first = board.canPersonalize && !personalized;
        try {
            await changes.keep(change);
            // From now on what others do to it doesn't reach them, which nothing else on the page says.
            if (first) desk.say(`This is your own version of ${board.name} now`);
            return true;
        } catch (failure) {
            desk.say(failureText(failure, 'Couldn’t save it. Try again.'), true);
            return false;
        }
    };
    // Closing the window now would lose it.
    useEffect(() => {
        if (!changes.saving) return;
        const ask = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', ask);
        return () => window.removeEventListener('beforeunload', ask);
    }, [changes.saving]);
    const add = (made: WidgetDto) => {
        if (widgets.length >= MAX_WIDGETS) return desk.say(FULL, true);
        const widget = { ...made, ...startOf(made, picks.period) };
        setLanded([...landed, widget.id]);
        if (arranging) draft.add(widget);
        else void keep((now) => withOne(now, widget, atEnd));
    };
    const edit = (widget: WidgetDto, isNew = false) => {
        setError(null);
        // The note about a removal is over: Undo would be about another board than the one that is changed now.
        setRemoved([]);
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
        const { id } = widget;
        return {
            onEdit: () => {
                onAdding(false);
                edit(widget);
            },
            onSet: (part) => void keep((now) => now.map((other) => (other.id === id ? { ...other, ...part } : other))),
            onResize: (size) => void keep((now) => resize(now, id, size)),
            onDuplicate: () => {
                if (widgets.length >= MAX_WIDGETS) return desk.say(FULL, true);
                const copy: WidgetDto = { ...widget, id: newWidgetId(), title: `${widgetName(widget).slice(0, NAME_MAX - COPY.length).trimEnd()}${COPY}`, locked: false };
                setLanded([copy.id]);
                void keep((now) => withOne(now, copy, (others) => besideOf(others, id)));
            },
            onMove: () => {
                grab.current = id;
                onArranging(true);
                setLanded([id]);
            },
            onRemove: (key) => {
                const taken = takenFrom(widgets, id);
                if (!taken) return;
                setRemoved([...removed, taken]);
                setByKey(key);
                // Refused, it is back on the board: there is nothing to undo.
                void keep((now) => without(now, id)).then((kept) => kept || setRemoved((now) => now.filter((other) => other !== taken)));
            },
        };
    };
    const undo = () => {
        const back = removed;
        setLanded(back.map(({ widget }) => widget.id));
        setRemoved([]);
        void keep((now) => back.reduceRight<readonly WidgetDto[]>(putBack, now)).then((kept) => kept || setRemoved(back));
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
        else if (back.current) {
            const { card } = back.current;
            back.current = null;
            const cell = card ? place.current?.querySelector(`[data-cell="${CSS.escape(card)}"]`) : null;
            ((cell && toolOf(cell)) ?? place.current)?.focus({ preventScroll: true });
        }
    }, [busy, editing?.id]);
    const guard = useFormDraftGuard({ isDirty: draft.dirty, enabled: busy, onDiscard: stop, stays: true });
    // Asked about while it was being saved, and saved by now: nothing is lost any more.
    const { discardModalOpen, handleDiscardAndLeave } = guard;
    useEffect(() => {
        if (discardModalOpen && !busy) handleDiscardAndLeave();
    }, [discardModalOpen, busy, handleDiscardAndLeave]);

    /** Saves the draft; false when it couldn't be, with why in `fail` unless there is a newer version to ask about. */
    const saveDraft = async (fail: (why: string) => void): Promise<boolean> => {
        setSaving(true);
        try {
            await changes.saveDraft(widgets, draft.of);
            return true;
        } catch (failure) {
            if (failure instanceof ApiClientError && failure.status === 409) setQuestion('newer');
            else fail(failureText(failure, 'Couldn’t save it. Try again.'));
            return false;
        } finally {
            setSaving(false);
        }
    };
    const saveAll = async () => {
        if (!(await saveDraft((why) => desk.say(why, true)))) return;
        stop();
        desk.say(canEdit ? 'Dashboard saved' : 'Your version is saved');
    };
    const saveOne = async () => {
        // While the board is arranged, the dashlet is a part of what its bar saves.
        if (arranging) return setEditing(null);
        setError(null);
        if (!(await saveDraft(setError))) return;
        draft.drop();
        setEditing(null);
        desk.say(`${editing?.isNew ? 'Added' : 'Saved'} ${edited ? widgetName(edited) : ''}`);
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
    const closeLibrary = () => {
        setLibrary(false);
        onAdding(false);
        // The button that opened it: the bar's, or one of the page's own.
        const opener = addButton.current ?? Array.from(document.querySelectorAll<HTMLElement>('[data-page-tools] button')).find((button) => button.offsetParent);
        opener?.focus({ preventScroll: true });
    };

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
            {/* One thing at a time: while a dashlet is set up, its card is the picture of what it will be. */}
            <Box ref={place} role="region" aria-label={board.name} tabIndex={-1} inert={editing !== null || (saving && arranging)} sx={{ outline: 'none', minWidth: 0 }}>
                {answer.data?.empty && !personalized && !busy ? (
                    <TabEmpty tab={key!} />
                ) : nothingRead.failure !== null && !busy ? (
                    <FailNote onRetry={nothingRead.retry}>{failureText(nothingRead.failure, 'Couldn’t read these numbers.')}</FailNote>
                ) : widgets.length > 0 ? (
                    <PicksProvider>
                        <Board
                            widgets={widgets}
                            page={page}
                            timed={picks.period}
                            tab={key !== null}
                            squeezed={beside && !roomy}
                            obeys={!canEdit}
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
                    if (!arranging) return undo();
                    setLanded(gone.map((widget) => widget.id));
                    draft.undo();
                }}
                onGone={() => (arranging ? draft.forget() : setRemoved([]))}
            />
            {question === 'reset' && <ResetDialog dashboard={board} onReset={stop} onClose={() => setQuestion(null)} />}
            {question === 'newer' && (
                <NewerQuestion
                    own={board.scope !== 'role' || !canEdit}
                    onLoad={async () => {
                        await changes.read();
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
