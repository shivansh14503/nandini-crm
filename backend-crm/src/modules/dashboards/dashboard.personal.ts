import { keepInColumns, type Widget } from './dashboard.definition.js';

/**
 * A board as one person arranged it for themselves (`DashboardPersonalLayout`): something built in (dashboard.tabs.ts), where
 * nothing is locked, or the dashboard of their role (Jira CRM-596). The admin designs the role's default and locks the
 * widgets everyone must keep; each person of the role can then add, change, remove, move and resize the others on a layout of
 * their own, and go back to the default by deleting it.
 *
 * A locked widget is the admin's: on a personal layout it has the place and width its owner gave it, and always shows what
 * the default shows now, for the time, the people and the conditions the admin set. Everything else on a personal layout is
 * its owner's, so later changes to the default's unlocked widgets don't reach it (the owner resets to take them).
 *
 * Pure; unit tested in dashboard.personal.test.ts.
 */

const lockedIn = (base: readonly Widget[]) => new Map(base.filter((widget) => widget.locked).map((widget) => [widget.id, widget]));

/** A locked widget where its owner put it. */
const placedAs = (pinned: Widget, { size, under }: Widget): Widget => ({ ...pinned, size, under });

/**
 * What the owner of a personal layout sees: their widgets, with the default's locked ones as they are now. A widget
 * the admin locked since is put back first when its owner had removed it; one the admin removed from the default goes;
 * one the admin unlocked becomes its owner's.
 */
export function personalWidgets(base: readonly Widget[], mine: readonly Widget[]): Widget[] {
    const locked = lockedIn(base);
    const inBase = new Set(base.map((widget) => widget.id));
    const kept = keepInColumns(mine, (widget) => !widget.locked || inBase.has(widget.id)).map((widget): Widget => {
        const pinned = locked.get(widget.id);
        if (pinned) return placedAs(pinned, widget);
        return widget.locked ? { ...widget, locked: false } : widget;
    });
    const placed = new Set(kept.map((widget) => widget.id));
    return [...keepInColumns(base, (widget) => widget.locked && !placed.has(widget.id)), ...kept];
}

/**
 * The layout a person saves, as it is stored: a locked widget of the default keeps only the place and width they gave it
 * (what it shows stays the admin's), and nothing else can be locked.
 */
export function personalLayout(base: readonly Widget[], next: readonly Widget[]): Widget[] {
    const locked = lockedIn(base);
    return next.map((widget) => {
        const pinned = locked.get(widget.id);
        return pinned ? placedAs(pinned, widget) : { ...widget, locked: false };
    });
}

/** A dashboard nobody arranges for themselves (a personal one) has nothing to lock. */
export const withoutLocks = (widgets: readonly Widget[]): Widget[] => widgets.map((widget) => (widget.locked ? { ...widget, locked: false } : widget));
