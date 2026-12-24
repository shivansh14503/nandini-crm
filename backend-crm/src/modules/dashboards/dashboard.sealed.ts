import { reportDefinitionSchema } from '../reports/report.definition.js';
import type { Widget } from './dashboard.definition.js';

/**
 * A widget whose report or records its viewer can't open goes out without what it was set to: conditions can name customers
 * and colleagues, and the page only says that it isn't open to them. The board comes back whole when they change something
 * else on it, so what was left out is put back from the stored one before it is saved.
 *
 * Pure; unit tested in dashboard.sealed.test.ts.
 */

/** What stands where a definition of the widget's own was. It is never run. */
const NOTHING_SET = reportDefinitionSchema.parse({ kind: 'table', columns: ['createdAt'] });

export const sealed = (widget: Widget): Widget => ({
    ...widget,
    source: widget.source.kind === 'own' ? { ...widget.source, definition: NOTHING_SET } : widget.source,
    options: null,
});

/** The widgets as the page sent them, each that went out sealed with what the `stored` one holds. `closed` tells which of those the user can't open. */
export function unsealed(next: readonly Widget[], stored: readonly Widget[], closed: (widget: Widget) => boolean): Widget[] {
    const kept = new Map(stored.filter(closed).map((widget) => [widget.id, widget]));
    return next.map((widget) => {
        const own = kept.get(widget.id);
        // Pointed at something else meanwhile: that is what they want now.
        if (!own || JSON.stringify(widget.source) !== JSON.stringify(sealed(own).source)) return widget;
        return { ...widget, source: own.source, options: widget.options ?? own.options };
    });
}
