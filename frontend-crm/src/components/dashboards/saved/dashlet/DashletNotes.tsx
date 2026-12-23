'use client';

import { useState, type ReactNode } from 'react';
import FilterAltOutlinedIcon from '@mui/icons-material/FilterAltOutlined';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import ScheduleIcon from '@mui/icons-material/Schedule';
import { Box } from '@mui/material';
import { countConditions } from '@/components/settings/conditions/ConditionBuilder';
import { useDashboardPeople } from '@/hooks/queries/useDashboards';
import type { DashboardFilters, WidgetDto } from '@/types/dashboard.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { periodText } from '../../filters/dashboardFilters';
import { peopleLabel } from '../../filters/PeoplePill';
import { dash, ellipsis, HOVER, plainButton, stillSx, tint, type } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { DashletTimeMenu } from './DashletTimeMenu';

export interface DashletNotesProps {
    widget: WidgetDto;
    page: DashboardFilters | null;
    /** Changes it at once; null = the viewer can't. */
    onSet: ((part: Partial<WidgetDto>) => void) | null;
    onEdit: (() => void) | null;
}

/** What a dashlet is narrowed to besides the page, after its name: a time, people and conditions of its own. A press changes them. */
export function DashletNotes({ widget, page, onSet, onEdit }: DashletNotesProps) {
    const today = useBusinessToday();
    const people = useDashboardPeople().data;
    const [timeAt, setTimeAt] = useState<HTMLElement | null>(null);
    const { period, options } = widget;
    const conditions = Object.values(options?.conditions ?? {}).reduce((sum, group) => sum + countConditions(group), 0);
    return (
        <>
            {period && (
                <Chip Icon={ScheduleIcon} label={periodText(period, today)} tip={'Its own time\nWhatever the page shows'} onPress={onSet && setTimeAt} menu />
            )}
            {widget.people && people && <Chip Icon={PeopleAltOutlinedIcon} label={peopleLabel(people, widget.people)} tip={'Its own people\nWhoever the page is narrowed to'} onPress={onEdit} />}
            {conditions > 0 && <Chip Icon={FilterAltOutlinedIcon} label={String(conditions)} says={plural(conditions, 'condition')} tip={`${plural(conditions, 'condition')}\nOnly records that meet ${conditions === 1 ? 'it' : 'them'} count`} onPress={onEdit} />}
            {onSet && <DashletTimeMenu widget={widget} page={page} anchor={timeAt} onSet={onSet} onClose={() => setTimeAt(null)} />}
        </>
    );
}

interface ChipProps {
    Icon: typeof ScheduleIcon;
    label: ReactNode;
    /** For screen readers, where the label is only a number. */
    says?: string;
    tip: string;
    onPress: ((at: HTMLElement) => void) | null;
    menu?: boolean;
}

function Chip({ Icon, label, says, tip, onPress, menu = false }: ChipProps) {
    return (
        <Box
            component={onPress ? 'button' : 'span'}
            {...(onPress ? { type: 'button' as const, onClick: (event: { currentTarget: HTMLElement }) => onPress(event.currentTarget), 'aria-haspopup': menu ? ('dialog' as const) : undefined } : {})}
            aria-label={says}
            data-tip={tip}
            sx={{
                ...plainButton,
                cursor: onPress ? 'pointer' : 'default',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                minWidth: 0,
                maxWidth: 200,
                height: 24,
                px: '8px',
                borderRadius: '7px',
                ...type.small,
                fontWeight: 600,
                color: dash.accentText,
                backgroundColor: tint(dash.accent, 10),
                transition: `background-color ${HOVER}`,
                ...(onPress ? { '&:hover': { backgroundColor: tint(dash.accent, 18) } } : {}),
                '@media (pointer: coarse)': { height: 32, px: '10px' },
                // A wall has nothing to press, and says it all the same.
                '[inert] &': { cursor: 'default' },
                ...stillSx,
            }}
        >
            <Icon aria-hidden sx={{ fontSize: 14, flexShrink: 0 }} />
            <Box component="span" sx={ellipsis}>
                {label}
            </Box>
        </Box>
    );
}
