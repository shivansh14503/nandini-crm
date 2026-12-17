import type { Widget } from './dashboard.definition.js';

/**
 * A role dashboard as one person arranged it for themselves (Jira CRM-596). The admin designs the role's default and
 * locks the widgets everyone must keep; each person of the role can then add, remove, move and resize widgets on a
 * layout of their own (`DashboardPersonalLayout`), and go back to the default by deleting it.
 *
 * A locked widget is the admin's: on a personal layout it keeps the place and width its owner gave it, and always
 * shows what the default shows now. Everything else on a personal layout is its owner's, so later changes to the
 * default's unlocked widgets don't reach it (the owner resets to take them).
 *
 * Pure; unit tested in dashboard.personal.test.ts.
 */

/**
 * What the owner of a personal layout sees: their widgets, with the default's locked ones as they are now. A widget
 * the admin locked since is put back first when its owner had removed it; one the admin removed from the default goes;
 * one the admin unlocked becomes its owner's.
 */
export function personalWidgets(base: readonly Widget[], mine: readonly Widget[]): Widget[] {
    const locked = new Map(base.filter((w) => w.locked).map((w) => [w.id, w]));
    const inBase = new Set(base.map((w) => w.id));
    const kept = mine.flatMap((widget): Widget[] => {
        const pinned = locked.get(widget.id);
        if (pinned) return [{ ...pinned, size: widget.size }];
        if (!widget.locked) return [widget];
        return inBase.has(widget.id) ? [{ ...widget, locked: false }] : [];
    });
    const placed = new Set(kept.map((w) => w.id));
    return [...base.filter((w) => w.locked && !placed.has(w.id)), ...kept];
}

/**
 * The layout a person saves, as it is stored: a locked widget of the default keeps only the width they gave it (what it
 * shows stays the admin's), and nothing else can be locked.
 */
export function personalLayout(base: readonly Widget[], next: readonly Widget[]): Widget[] {
    const locked = new Map(base.filter((w) => w.locked).map((w) => [w.id, w]));
    return next.map((widget) => {
        const pinned = locked.get(widget.id);
        return pinned ? { ...pinned, size: widget.size } : { ...widget, locked: false };
    });
}

/** A dashboard nobody arranges for themselves (a personal one) has nothing to lock. */
export const withoutLocks = (widgets: readonly Widget[]): Widget[] => widgets.map((widget) => (widget.locked ? { ...widget, locked: false } : widget));
