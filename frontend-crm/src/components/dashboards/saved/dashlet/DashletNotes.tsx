'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import FilterAltOutlinedIcon from '@mui/icons-material/FilterAltOutlined';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import ScheduleIcon from '@mui/icons-material/Schedule';
import { Box } from '@mui/material';
import { countConditions } from '@/components/settings/conditions/ConditionBuilder';
import { useAuth } from '@/context/AuthContext';
import { useDashboardPeople, useWidgetRun } from '@/hooks/queries/useDashboards';
import { runsDefinition, type DashboardFilters, type Period, type WidgetDto } from '@/types/dashboard.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { periodText } from '../../filters/dashboardFilters';
import { peopleLabel } from '../../filters/PeoplePill';
import { NoteChip } from '../../kit/Card';
import { dash, ellipsis, HOVER, plainButton, stillSx, tint, type } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { runOf } from './asks';
import { DashletTimeMenu } from './DashletTimeMenu';
import { aboutTime, nowDateOf, ownTime } from './time';
import { useDashletDates } from './useDashletDates';

export interface DashletNotesProps {
    widget: WidgetDto;
    page: DashboardFilters | null;
    /** The page has a picker for its period. */
    timed: boolean;
    /** Changes it at once; null = the viewer can't. */
    onSet: ((part: Partial<WidgetDto>) => void) | null;
    onEdit: (() => void) | null;
}

/** What a dashlet is narrowed to besides the page, after its name: a time, people and conditions of its own. A press changes them. */
export function DashletNotes({ widget, page, timed, onSet, onEdit }: DashletNotesProps) {
    const people = useDashboardPeople().data;
    const viewer = useAuth().user?.username.toLowerCase();
    // One about a single person is that person's own on their screen.
    const whose = widget.people?.kind === 'user' && widget.people.username.toLowerCase() === viewer ? ({ kind: 'me' } as const) : widget.people;
    const [timeAt, setTimeAt] = useState<HTMLElement | null>(null);
    const time = ownTime(widget);
    const conditions = Object.values(widget.options?.conditions ?? {}).reduce((sum, group) => sum + countConditions(group), 0);
    const has = time !== null;
    /** The card's More button, once the time was given up from its chip. That goes, and the keyboard goes on from there. */
    const next = useRef<HTMLElement | null>(null);
    useEffect(() => {
        if (has) return;
        next.current?.focus({ preventScroll: true });
        next.current = null;
    }, [has]);
    const set = (part: Partial<WidgetDto>) => {
        if (!ownTime({ ...widget, ...part })) next.current = timeAt?.closest('[data-cell]')?.querySelector<HTMLElement>('[data-tools] > button') ?? null;
        onSet?.(part);
    };
    return (
        <>
            {time && <TimeChip widget={widget} page={page} timed={timed} time={time} onPress={onSet && setTimeAt} />}
            {whose && people && <Chip Icon={PeopleAltOutlinedIcon} label={peopleLabel(people, whose)} tip={'Its own people\nWhoever the page is narrowed to'} onPress={onEdit} />}
            {conditions > 0 && <Chip Icon={FilterAltOutlinedIcon} label={String(conditions)} says={plural(conditions, 'condition')} tip={`${plural(conditions, 'condition')}\nOnly records that meet ${conditions === 1 ? 'it' : 'them'} count`} onPress={onEdit} />}
            {onSet && <DashletTimeMenu widget={widget} page={page} timed={timed} anchor={timeAt} align="left" onSet={set} onClose={() => setTimeAt(null)} />}
        </>
    );
}

/** A time of the dashlet's own; its tooltip says what that is about, and by which date. */
function TimeChip({ widget, page, timed, time, onPress }: Pick<DashletNotesProps, 'widget' | 'page' | 'timed'> & { time: Period; onPress: ChipProps['onPress'] }) {
    const today = useBusinessToday();
    // What runs a definition says itself which date it went by: a report can keep one of its own.
    const ran = useWidgetRun(runOf(widget, page)).data?.filters.period?.label;
    // Every date is not what a definition shows that keeps some of its own: what it runs says so, and until then nothing is said.
    const every = time.preset === 'all';
    const { dates, keeps, loading } = useDashletDates(widget, every || !runsDefinition(widget.source));
    if (loading) return null;
    if (every && keeps) return <NoteChip label="Own dates" tip="It keeps dates of its own, not the page’s" />;
    const date = ran ?? dates?.find(({ key }) => key === nowDateOf(widget)?.field)?.label;
    return <Chip Icon={ScheduleIcon} label={periodText(time, today)} tip={aboutTime(widget, time, { date, timed })} onPress={onPress} menu />;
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
