import { useState } from 'react';
import { toWidget, type DashboardDto, type WidgetDto } from '@/types/dashboard.types';

interface Draft {
    widgets: WidgetDto[];
    /** The dashboard as it was read when the first thing was changed: what is saved replaces that one. */
    of: DashboardDto;
}

/** A widget that was taken off, and where it stood. */
interface Removed {
    widget: WidgetDto;
    at: number;
}

/** What is stored of the widgets, to tell whether anything about them changed. */
const stored = (widgets: readonly WidgetDto[]) => JSON.stringify(widgets.map(toWidget));

/**
 * The widgets of a dashboard while it is arranged. The first change starts a draft; from then on, reading the dashboard
 * again doesn't touch it, until it is saved or dropped.
 */
export function useDraft(dashboard: DashboardDto) {
    const [draft, setDraft] = useState<Draft | null>(null);
    const [removed, setRemoved] = useState<Removed[]>([]);
    const widgets: readonly WidgetDto[] = draft?.widgets ?? dashboard.widgets;

    const change = (next: (widgets: readonly WidgetDto[]) => WidgetDto[]) => setDraft((now) => ({ of: now?.of ?? dashboard, widgets: next(now?.widgets ?? dashboard.widgets) }));

    return {
        widgets,
        dirty: draft !== null && stored(draft.widgets) !== stored(draft.of.widgets),
        /** When the version the draft started from was saved: the server refuses the draft if there is a newer one. */
        since: (draft?.of ?? dashboard).updatedAt,
        order: (next: WidgetDto[]) => change(() => next),
        add: (widget: WidgetDto) => change((now) => [...now, widget]),
        /** Changes one widget. */
        edit: (id: string, part: Partial<WidgetDto>) => change((now) => now.map((widget) => (widget.id === id ? { ...widget, ...part } : widget))),
        /** The ones taken off since the note about them came up. */
        removed: removed.map(({ widget }) => widget),
        remove: (id: string) => {
            const at = widgets.findIndex((widget) => widget.id === id);
            if (at < 0) return;
            setRemoved([...removed, { widget: widgets[at], at }]);
            change((now) => now.filter((widget) => widget.id !== id));
        },
        /** Puts them back where they stood, the last one first. */
        undo: () => {
            change((now) => removed.reduceRight((list, { widget, at }) => [...list.slice(0, at), widget, ...list.slice(at)], [...now]));
            setRemoved([]);
        },
        forget: () => setRemoved([]),
        drop: () => {
            setDraft(null);
            setRemoved([]);
        },
    };
}
