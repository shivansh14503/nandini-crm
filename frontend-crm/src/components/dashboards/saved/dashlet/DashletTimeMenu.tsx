'use client';

import { usePeriodFields, useWidgetRun } from '@/hooks/queries/useDashboards';
import { isReportSource, type WidgetDto } from '@/types/dashboard.types';
import type { ReportDefinition } from '@/types/report.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { TimeMenu, type TimeMenuProps } from '../../filters/TimeMenu';
import { widgetName } from '../widgetFace';
import { runOf } from './asks';
import { chosenTime, keepsOwnDates, pickedTime, timeOf, usualDate, type TimePage } from './time';

export interface DashletTimeOptions extends TimePage {
    widget: WidgetDto;
    /** What it runs; left out where only the server knows it, for a report. */
    definition?: ReportDefinition | null;
}

/** What can be picked for the time of a dashlet, and by which date of its records that goes. `read`: those dates are wanted. */
export function useDashletTime({ widget, page, timed, definition }: DashletTimeOptions, read: boolean) {
    const today = useBusinessToday();
    const { source, periodField } = widget;
    const runs = source.kind === 'own' ? source.definition : (definition ?? null);
    const known = timeOf(widget, { page, timed }, today);
    const dates = usePeriodFields((read && known?.dated?.module) || null).data;
    // What a report runs isn't known here, but what became of the page's period is: it didn't reach one that keeps dates of its own.
    const asked = read && isReportSource(source) && !runs ? runOf(widget, page) : null;
    const ran = useWidgetRun(asked).data;
    const keeps = asked && ran ? !asked.ownPeriod && asked.period.preset !== 'all' && !ran.filters.period : keepsOwnDates(widget, runs, dates);
    return {
        today,
        time: keeps ? timeOf(widget, { page, timed }, today, keeps) : known,
        dates,
        /** The date it goes by; null = one of the definition's own, or it isn't known. */
        date: periodField ?? known?.dated?.standard ?? (runs && dates ? usualDate(runs, dates) : null),
        keeps,
    };
}

export interface DashletTimeMenuProps extends DashletTimeOptions, Pick<TimeMenuProps, 'anchor' | 'align' | 'onClose'> {
    onSet: (part: Partial<WidgetDto>) => void;
}

/** The time menu of a dashlet, with what that dashlet can go by. */
export function DashletTimeMenu({ anchor, align, onSet, onClose, ...of }: DashletTimeMenuProps) {
    const { widget } = of;
    // The dates are read once the menu is wanted.
    const { today, time, dates, date } = useDashletTime(of, anchor !== null);
    if (!time) return null;
    const { value, choices, chosen, ahead, short, most } = time;
    return (
        <TimeMenu
            anchor={anchor}
            align={align}
            name={widgetName(widget)}
            value={value}
            choices={choices}
            chosen={chosen}
            ahead={ahead}
            short={short}
            most={most}
            today={today}
            dates={dates && { options: dates, value: date, onChange: (periodField) => onSet({ periodField }) }}
            onPick={(period) => onSet(pickedTime(widget, period, today))}
            onChoose={(key) => onSet(chosenTime(key))}
            onClose={onClose}
        />
    );
}
