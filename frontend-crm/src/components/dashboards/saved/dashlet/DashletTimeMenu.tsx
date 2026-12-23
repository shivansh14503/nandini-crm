'use client';

import { usePeriodFields } from '@/hooks/queries/useDashboards';
import { runsDefinition, type DashboardFilters, type WidgetDto } from '@/types/dashboard.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { TimeMenu } from '../../filters/TimeMenu';
import { chosenTime, pickedTime, timeOf } from './time';

export interface DashletTimeMenuProps {
    widget: WidgetDto;
    /** What the page shows: what "Same as the page" stands for. */
    page: DashboardFilters | null;
    /** Where it opens; null = closed. */
    anchor: HTMLElement | null;
    onSet: (part: Partial<WidgetDto>) => void;
    onClose: () => void;
}

/** The time menu of a dashlet, with what that dashlet can go by. */
export function DashletTimeMenu({ widget, page, anchor, onSet, onClose }: DashletTimeMenuProps) {
    const today = useBusinessToday();
    const time = timeOf(widget, page, today);
    const dated = runsDefinition(widget.source) ? (widget.report?.module ?? null) : (time?.dated?.module ?? null);
    // Read once the menu is wanted.
    const fields = usePeriodFields(anchor ? dated : null);
    if (!time) return null;
    const { value, choices, chosen, ahead, short } = time;
    return (
        <TimeMenu
            anchor={anchor}
            value={value}
            choices={choices}
            chosen={chosen}
            ahead={ahead}
            short={short}
            today={today}
            dates={dated && fields.data ? { options: fields.data, value: widget.periodField ?? time.dated?.standard ?? null, onChange: (periodField) => onSet({ periodField }) } : undefined}
            onPick={(period) => onSet(pickedTime(widget, period, today))}
            onChoose={(key) => onSet(chosenTime(key))}
            onClose={onClose}
        />
    );
}
