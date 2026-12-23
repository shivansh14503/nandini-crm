'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AddIcon from '@mui/icons-material/Add';
import DashboardCustomizeOutlinedIcon from '@mui/icons-material/DashboardCustomizeOutlined';
import { Box, Button, useMediaQuery, useTheme } from '@mui/material';
import { UnsavedChangesModal } from '@/components/common/UnsavedChangesModal';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDashboardMutations, useSavedDashboard } from '@/hooks/queries/useDashboards';
import { useFormDraftGuard } from '@/hooks/useFormDraftGuard';
import { ApiClientError } from '@/services/apiClient';
import { toWidget, type DashboardDto, type DashboardFilters } from '@/types/dashboard.types';
import { dash, surface } from '../kit/dash';
import { GAP } from '../kit/Layout';
import { EmptyNote } from '../kit/States';
import { useDesk } from '../records/desk';
import { failureText } from '../screens/ScreenGate';
import { ArrangeBar } from './board/ArrangeBar';
import { Board } from './board/Board';
import { NewerQuestion, ResetQuestion } from './board/BoardQuestions';
import { ChangeWidgetDialog } from './board/ChangeWidgetDialog';
import { UndoNote } from './board/UndoNote';
import { useDraft } from './board/useDraft';
import { BESIDE_LIBRARY, WidgetLibrary } from './board/WidgetLibrary';

export interface SavedDashboardProps {
    dashboard: DashboardDto;
    /** Null while it isn't known yet whom the viewer may pick. */
    filters: DashboardFilters | null;
    /** Its widgets are being arranged: its own Save / Cancel bar shows in place of the page's header. */
    editing: boolean;
    onEditing: (editing: boolean) => void;
}

/** How long a card that just came stays tinted. */
const LANDED_MS = 1_400;
const NONE: readonly string[] = [];

/**
 * A dashboard somebody put together: reports and panels side by side. Whoever may change it arranges it in place; anybody
 * else who sees it through their role arranges a version of their own.
 */
export function SavedDashboard({ dashboard, filters, editing, onEditing }: SavedDashboardProps) {
    const { id, canEdit, canPersonalize } = dashboard;
    const desk = useDesk();
    const wide = useMediaQuery(useTheme().breakpoints.up('lg'));
    const { refetch } = useSavedDashboard(id);
    const { update, saveLayout, resetLayout } = useDashboardMutations();
    const draft = useDraft(dashboard);
    /** Null: nobody opened or closed it yet. Over an empty dashboard it opens by itself. */
    const [library, setLibrary] = useState<boolean | null>(null);
    const [changing, setChanging] = useState<string | null>(null);
    const [question, setQuestion] = useState<'reset' | 'newer' | null>(null);
    const [landed, setLanded] = useState(NONE);
    const [byKey, setByKey] = useState(false);
    const addButton = useRef<HTMLButtonElement>(null);
    const board = useRef<HTMLDivElement>(null);

    const { widgets } = draft;
    const saving = update.isPending || saveLayout.isPending;
    const libraryOpen = editing && (library ?? widgets.length === 0);
    const beside = libraryOpen && wide;
    // Behind a library that lies over the board nobody would see a card land: it waits until that is closed.
    const landing = libraryOpen && !beside ? NONE : landed;
    useEffect(() => {
        if (!landing.length) return;
        const timer = setTimeout(() => setLanded(NONE), LANDED_MS);
        return () => clearTimeout(timer);
    }, [landing]);

    const stop = () => {
        draft.drop();
        setLibrary(null);
        setChanging(null);
        setQuestion(null);
        setLanded(NONE);
        onEditing(false);
    };
    /** Arranging is over, but the board not yet free: the button that was pressed is gone, the keyboard goes on from the board. */
    const leaving = useRef(false);
    useEffect(() => {
        if (editing || !leaving.current) leaving.current = editing;
        else if (!saving) {
            leaving.current = false;
            board.current?.focus({ preventScroll: true });
        }
    }, [editing, saving]);
    const guard = useFormDraftGuard({ isDirty: draft.dirty, enabled: editing, onDiscard: stop });

    const save = async () => {
        const stored = widgets.map(toWidget);
        try {
            await (canEdit ? update.mutateAsync({ id, widgets: stored, updatedAt: draft.since! }) : saveLayout.mutateAsync({ id, widgets: stored }));
            stop();
            desk.say(canEdit ? 'Dashboard saved' : 'Your version is saved');
        } catch (error) {
            if (error instanceof ApiClientError && error.status === 409) setQuestion('newer');
            else desk.say(failureText(error, 'Couldn’t save the dashboard. Try again.'), true);
        }
    };
    const closeLibrary = useCallback(() => {
        setLibrary(false);
        addButton.current?.focus({ preventScroll: true });
    }, []);

    const changed = widgets.find((widget) => widget.id === changing);
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: GAP, minWidth: 0, pr: beside ? BESIDE_LIBRARY : 0 }}>
            {editing && (
                <ArrangeBar
                    dashboard={dashboard}
                    count={widgets.length}
                    dirty={draft.dirty}
                    saving={saving}
                    onSave={() => void save()}
                    onCancel={() => guard.confirmDiscard(stop)}
                    onReset={() => setQuestion('reset')}
                    adding={libraryOpen}
                    onAdd={() => setLibrary(!libraryOpen)}
                    addButton={addButton}
                />
            )}
            <Box ref={board} role="region" aria-label={dashboard.name} tabIndex={-1} inert={saving} sx={{ outline: 'none', minWidth: 0 }}>
                {widgets.length > 0 ? (
                    <Board
                        widgets={widgets}
                        filters={filters}
                        landed={landing}
                        arranging={
                            editing
                                ? {
                                      locks: !canEdit ? 'obey' : dashboard.scope === 'role' ? 'set' : 'none',
                                      onOrder: draft.order,
                                      onResize: (widget, size) => draft.edit(widget, { size }),
                                      onLock: (widget, locked) => draft.edit(widget, { locked }),
                                      onEdit: setChanging,
                                      onRemove: (widget, key) => {
                                          draft.remove(widget);
                                          setByKey(key);
                                      },
                                  }
                                : null
                        }
                    />
                ) : (
                    <Box sx={{ ...surface, display: 'flex', minHeight: 320, ...(editing ? { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: dash.lineStrong, boxShadow: 'none' } : {}) }}>
                        <EmptyNote Icon={DashboardCustomizeOutlinedIcon} title="Reports and panels you pick, side by side">
                            {(canEdit || canPersonalize) && !libraryOpen && (
                                <Button
                                    variant="contained"
                                    startIcon={<AddIcon sx={{ fontSize: 18 }} />}
                                    onClick={() => {
                                        setLibrary(true);
                                        onEditing(true);
                                    }}
                                    sx={{ ...primaryButtonSx, minHeight: 40 }}
                                >
                                    Add widgets
                                </Button>
                            )}
                        </EmptyNote>
                    </Box>
                )}
            </Box>
            {libraryOpen && (
                <WidgetLibrary
                    widgets={widgets}
                    docked={beside}
                    onAdd={(widget) => {
                        draft.add(widget);
                        setLibrary(true);
                        setLanded([...landed, widget.id]);
                    }}
                    onClose={closeLibrary}
                />
            )}
            {editing && (
                <UndoNote
                    removed={draft.removed}
                    byKey={byKey}
                    onUndo={() => {
                        setLanded(draft.removed.map((widget) => widget.id));
                        draft.undo();
                    }}
                    onGone={draft.forget}
                />
            )}
            {editing && changed && (
                <ChangeWidgetDialog
                    widget={changed}
                    onApply={(widget) => {
                        draft.edit(widget.id, widget);
                        setChanging(null);
                    }}
                    onClose={() => setChanging(null)}
                />
            )}
            {question === 'reset' && (
                <ResetQuestion
                    dashboard={dashboard}
                    onReset={async () => {
                        await resetLayout.mutateAsync(id);
                        stop();
                        desk.say('Back to your role’s default');
                    }}
                    onClose={() => setQuestion(null)}
                />
            )}
            {question === 'newer' && (
                <NewerQuestion
                    onLoad={async () => {
                        await refetch({ throwOnError: true });
                        draft.drop();
                        setQuestion(null);
                    }}
                    onClose={() => setQuestion(null)}
                />
            )}
            <UnsavedChangesModal open={guard.discardModalOpen} onKeepEditing={guard.handleKeepEditing} onDiscardAndLeave={guard.handleDiscardAndLeave} />
        </Box>
    );
}
