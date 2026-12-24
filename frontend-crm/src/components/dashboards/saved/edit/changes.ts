import { PLAIN_OPTIONS, runsDefinition, type Widget, type WidgetDto, type WidgetOptions } from '@/types/dashboard.types';
import type { ReportModule } from '@/types/report.types';
import { DASHLET_SPECS } from '../dashlet/specs';
import { fits, ownTime, pickedTime } from '../dashlet/time';
import type { What } from './definitions';
import { startDate } from './starts';

/** What can be set on a dashlet, and what of it stays when it shows something else. Pure. */

/** Modules whose records belong to nobody. */
const OWNERLESS: ReadonlySet<ReportModule> = new Set(['products', 'sub-opportunities']);

/** It can be narrowed to people. */
export const takesPeople = ({ source, report }: Pick<WidgetDto, 'source' | 'report'>): boolean => (runsDefinition(source) ? !(report && OWNERLESS.has(report.module)) : DASHLET_SPECS[source.widgetKey].people);

/** It shows a list, whose rows somebody can have counted off. */
const isList = ({ source, view }: Pick<Widget, 'source' | 'view'>): boolean => (runsDefinition(source) ? view === 'list' : DASHLET_SPECS[source.widgetKey].rows !== null);

/** Its options with one of them changed; null once none is set. */
export function withOptions({ options }: Pick<Widget, 'options'>, part: Partial<WidgetOptions>): Pick<Widget, 'options'> {
    const next = { ...(options ?? PLAIN_OPTIONS), ...part };
    const plain = !next.parts && !next.measure && !Object.keys(next.conditions).length && !Object.keys(next.columns).length;
    return { options: plain ? null : next };
}

/** What is kept by module, with one module's changed; undefined takes it out. */
export function withModule<T>(byModule: Partial<Record<ReportModule, T>> | undefined, module: ReportModule, value: T | undefined): Partial<Record<ReportModule, T>> {
    const next = { ...byModule };
    if (value === undefined) delete next[module];
    else next[module] = value;
    return next;
}

/** What another pick of what it shows changes: name, width, people and time stay as far as the new thing has them; what was set for the old one goes. */
export function showing(widget: WidgetDto, what: What, today: string): Partial<WidgetDto> {
    const next = { ...widget, ...what, options: null };
    const time = ownTime(next);
    const period = time && fits(time, next, today) ? time : null;
    // Another module has other dates.
    const picked = what.report && what.report.module === widget.report?.module ? widget.periodField : null;
    const periodField = picked ?? (what.source.kind === 'own' ? startDate(what.source.module) : null);
    return {
        ...what,
        options: null,
        rows: isList(next) ? widget.rows : null,
        people: takesPeople(next) ? widget.people : null,
        periodField,
        period,
        ...(period ? pickedTime({ ...next, periodField }, period, today) : {}),
    };
}
