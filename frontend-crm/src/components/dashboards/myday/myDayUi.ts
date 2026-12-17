import type { SvgIconComponent } from '@mui/icons-material';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import HistoryToggleOffRoundedIcon from '@mui/icons-material/HistoryToggleOffRounded';
import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined';
import { ROUTES } from '@/config/constants';
import type { ModuleKey } from '@/theme/moduleColors';
import type { MyDayKey, MyDayRow, MyDaySection } from '@/types/dashboard.types';
import { businessWallClock, fmtCount, fmtShortDay, fmtTime } from '@/utils/formats';

/**
 * How each section of My Day (CRM-594) looks and where it leads: the tile of the strip, the drawer behind it and the
 * "My work" widget all read from here, so a section says the same thing wherever it shows.
 */

export interface MyDayMeta {
    label: string;
    icon: SvgIconComponent;
    /** The module whose identity colour the tile wears; null = the brand accent. */
    module: ModuleKey | null;
    /** What the tile says with nothing open. */
    clear: string;
    /** What the tile says while things are open and nothing is late or timed. */
    open: string;
    /** What `alert` counts ("2 late"); null when the section's number is the alert itself. */
    alertWord: string | null;
    /** How loud `alert` is: late work is an error, something ending soon a warning. */
    alertTone: 'error' | 'warning';
    /** The page that lists the whole section. */
    allLabel: string;
    allHref: (day: string) => string;
}

export const MY_DAY_META: Record<MyDayKey, MyDayMeta> = {
    'today-schedule': {
        label: 'Today',
        icon: EventNoteOutlinedIcon,
        module: 'activities',
        clear: 'Nothing left today',
        open: 'Left to do today',
        alertWord: 'late',
        alertTone: 'error',
        allLabel: 'Open the calendar',
        allHref: (day) => `${ROUTES.CALENDAR}?view=agenda&date=${day}`,
    },
    'overdue-work': {
        label: 'Overdue',
        icon: HistoryToggleOffRoundedIcon,
        module: null,
        clear: 'Nothing overdue',
        open: 'Still open from earlier days',
        alertWord: null,
        alertTone: 'error',
        allLabel: 'Open my activities',
        allHref: () => `${ROUTES.ACTIVITIES}?mine=1`,
    },
    'approvals-waiting': {
        label: 'Approvals',
        icon: FactCheckOutlinedIcon,
        module: null,
        clear: 'Nothing waits on you',
        open: 'Waiting for your decision',
        alertWord: null,
        alertTone: 'error',
        allLabel: 'Open approvals',
        allHref: () => ROUTES.APPROVALS,
    },
    'my-tickets': {
        label: 'My tickets',
        icon: ConfirmationNumberOutlinedIcon,
        module: 'tickets',
        clear: 'No open tickets',
        open: 'Open and assigned to you',
        alertWord: 'past due',
        alertTone: 'error',
        allLabel: 'Open tickets',
        allHref: () => ROUTES.TICKETS,
    },
    'my-renewals': {
        label: 'Renewals',
        icon: HandshakeOutlinedIcon,
        module: 'contracts',
        clear: 'None in the next 30 days',
        open: 'Ending in the next 30 days',
        alertWord: 'ending soon',
        alertTone: 'warning',
        allLabel: 'Open expiring contracts',
        allHref: () => `${ROUTES.CONTRACTS}?view=expiring_soon`,
    },
};

/** The page a row opens. */
export function rowHref(row: MyDayRow): string {
    switch (row.module) {
        case 'activities':
            return ROUTES.ACTIVITY_DETAIL(row.recordId);
        case 'leads':
            return ROUTES.LEAD_DETAIL(row.recordId);
        case 'opportunities':
            return ROUTES.OPPORTUNITY_DETAIL(row.recordId);
        case 'contracts':
            return ROUTES.CONTRACT_DETAIL(row.recordId);
        case 'tickets':
            return ROUTES.TICKET_DETAIL(row.recordId);
        case 'approvals':
            return `${ROUTES.APPROVALS}?request=${encodeURIComponent(row.recordId)}`;
    }
}

/** An instant on the business clock: the time alone on `today`, else the short day and the time. */
export function whenText(iso: string, today: string): string {
    const wall = businessWallClock(iso);
    if (!wall) return '';
    const day = wall.slice(0, 10);
    return day === today ? fmtTime(wall) : `${fmtShortDay(day)}, ${fmtTime(wall)}`;
}

/** When a row is about: its time, or its day ("All day" for today's). */
export function rowWhen(row: MyDayRow, today: string): string {
    if (row.at) return whenText(row.at, today);
    if (!row.day) return '';
    return row.day === today ? 'All day' : fmtShortDay(row.day);
}

/** The line under a tile's number: what needs attention, else what comes next, else what the number counts. */
export function tileHint(section: MyDaySection, today: string): string {
    const meta = MY_DAY_META[section.key];
    if (section.count === 0) return meta.clear;
    if (section.alert > 0 && meta.alertWord) return `${fmtCount(section.alert)} ${meta.alertWord}`;
    if (section.nextAt) return `Next: ${whenText(section.nextAt, today)}`;
    return meta.open;
}
