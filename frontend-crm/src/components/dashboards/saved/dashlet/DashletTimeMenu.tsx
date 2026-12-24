'use client';

import type { WidgetDto } from '@/types/dashboard.types';
import type { ReportDefinition } from '@/types/report.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { TimeMenu, type TimeMenuProps } from '../../filters/TimeMenu';
import { widgetName } from '../widgetFace';
import { chosenTime, datedBy, nowDateOf, pickedTime, timeOf, usualDate, type TimePage } from './time';
import { useDashletDates } from './useDashletDates';

export interface DashletTimeOptions extends TimePage {
    widget: WidgetDto;
    /** What it runs, where that is known; a report's is read otherwise. */
    definition?: ReportDefinition | null;
}

/** What can be picked for the time of a dashlet, and by which date of its records that goes. `read`: those dates are wanted. */
export function useDashletTime({ widget, page, timed, definition }: DashletTimeOptions, read: boolean) {
    const today = useBusinessToday();
    const { definition: runs, dates, keeps, loading } = useDashletDates(widget, read, definition);
    const now = nowDateOf(widget);
    return {
        today,
        time: timeOf(widget, { page, timed }, today, keeps),
        /** Which one it goes by can't be said of a report that couldn't be read. */
        dates: now || runs ? dates : undefined,
        /** The date it goes by; null = those its definition keeps. */
        date: now ? (now.field ?? null) : (widget.periodField ?? (runs && dates ? usualDate(runs, dates) : null)),
        keeps,
        loading,
    };
}

export interface DashletTimeMenuProps extends DashletTimeOptions, Pick<TimeMenuProps, 'anchor' | 'align' | 'onClose'> {
    onSet: (part: Partial<WidgetDto>) => void;
}

/** The time menu of a dashlet, with what that dashlet can go by. */
export function DashletTimeMenu({ anchor, align, onSet, onClose, ...of }: DashletTimeMenuProps) {
    const { widget } = of;
    // The dates are read once the menu is wanted, and it opens with what can really be picked.
    const { today, time, dates, date, loading } = useDashletTime(of, anchor !== null);
    if (!time) return null;
    const { value, choices, chosen, ahead, short, most } = time;
    return (
        <TimeMenu
            anchor={loading ? null : anchor}
            align={align}
            name={widgetName(widget)}
            value={value}
            choices={choices}
            chosen={chosen}
            ahead={ahead}
            short={short}
            most={most}
            today={today}
            dates={dates && { options: dates, value: date, onChange: (field) => onSet(datedBy(field, time)) }}
            onPick={(period) => onSet(pickedTime(widget, period, today))}
            onChoose={(key) => onSet(chosenTime(key))}
            onClose={onClose}
        />
    );
}
