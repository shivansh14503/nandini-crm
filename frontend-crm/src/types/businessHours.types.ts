/**
 * Admin › Company › Business hours (ORG-02, Jira CRM-264). Mirrors backend modules/business-hours (contractSync.test.ts
 * checks the setting key, the limit and the default).
 */

export const BUSINESS_HOURS_SETTING_KEY = 'company.businessHours';
export const MAX_WINDOWS_PER_DAY = 3;

/** ISO weekdays as keys: 1 = Monday … 7 = Sunday. */
export const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const WEEKDAY_NAMES: Record<Weekday, string> = { '1': 'Monday', '2': 'Tuesday', '3': 'Wednesday', '4': 'Thursday', '5': 'Friday', '6': 'Saturday', '7': 'Sunday' };

/** One opening window, `HH:mm`; `end` may be `24:00`. */
export interface HoursWindow {
    start: string;
    end: string;
}

export interface BusinessHoursSettings {
    week: Record<Weekday, HoursWindow[]>;
    /** Active company holidays are closed days. */
    holidaysClosed: boolean;
}

/** Built-in: Monday to Saturday, 09:00 to 19:00; holidays closed. */
export const defaultBusinessHours = (): BusinessHoursSettings => {
    const open = (): HoursWindow[] => [{ start: '09:00', end: '19:00' }];
    return { week: { '1': open(), '2': open(), '3': open(), '4': open(), '5': open(), '6': open(), '7': [] }, holidaysClosed: true };
};

export interface BusinessHoursPreviewDay {
    day: string;
    weekday: Weekday;
    open: HoursWindow[];
    holiday: string | null;
}

/** `POST /api/admin/business-hours/preview`: wall clocks (`YYYY-MM-DDTHH:mm`) in the business time zone. */
export interface BusinessHoursPreview {
    timeZone: string;
    now: string;
    openNow: boolean;
    closesAt: string | null;
    nextOpening: string | null;
    in4BusinessHours: string | null;
    in2BusinessDays: string | null;
    days: BusinessHoursPreviewDay[];
}
