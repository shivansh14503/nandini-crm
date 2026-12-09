import type { ReportModule } from './report.types';

/**
 * Scheduled reports (RPT-04, Jira CRM-343): backend modules/report-schedules. The constants are checked against
 * schedule.core.ts by the backend's contractSync test.
 */

export const SCHEDULE_TARGETS = ['report', 'dashboard'] as const;
export type ScheduleTarget = (typeof SCHEDULE_TARGETS)[number];
export const REPORT_SOURCES = ['saved', 'standard'] as const;
export type ReportSource = (typeof REPORT_SOURCES)[number];
export const SCHEDULE_FORMATS = ['pdf', 'xlsx', 'csv'] as const;
export type ScheduleFormat = (typeof SCHEDULE_FORMATS)[number];
export const SCHEDULE_FREQUENCIES = ['daily', 'workdays', 'weekly', 'monthly'] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];
export const RUN_OUTCOMES = ['done', 'partial', 'failed', 'skipped'] as const;
export type ScheduleRunOutcome = (typeof RUN_OUTCOMES)[number];

/** `dayOfPeriod` of a monthly schedule that runs on the month's last day. */
export const LAST_DAY_OF_MONTH = 31;
export const MAX_MONTH_DAY = 28;
export const MAX_SCHEDULES_PER_USER = 50;
export const MAX_RECIPIENT_USERS = 50;
export const MAX_RECIPIENT_ROLES = 20;

export const FORMAT_LABELS: Record<ScheduleFormat, string> = {
    pdf: 'PDF',
    xlsx: 'Excel',
    csv: 'CSV',
};
export const FREQUENCY_LABELS: Record<ScheduleFrequency, string> = {
    daily: 'Every day',
    workdays: 'Every working day',
    weekly: 'Every week',
    monthly: 'Every month',
};
export const WEEKDAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export interface ScheduleRecipients {
    users: string[];
    roleIds: number[];
}

export interface ReportScheduleDto {
    id: string;
    name: string;
    targetKind: ScheduleTarget;
    reportSource: ReportSource | null;
    targetId: string;
    /** Null when the report or dashboard was deleted. */
    targetName: string | null;
    module: ReportModule | null;
    format: ScheduleFormat;
    frequency: ScheduleFrequency;
    dayOfPeriod: number | null;
    hour: number;
    /** "Every Monday at 09:00". */
    timing: string;
    recipients: ScheduleRecipients;
    skipEmpty: boolean;
    isActive: boolean;
    nextRunAt: string | null;
    lastRunAt: string | null;
    lastOutcome: ScheduleRunOutcome | null;
    lastResult: string | null;
    owner: string;
    ownerName: string;
    createdAt: string;
    updatedAt: string;
}

export interface ReportScheduleInput {
    name: string;
    targetKind: ScheduleTarget;
    reportSource: ReportSource | null;
    targetId: string;
    format: ScheduleFormat;
    frequency: ScheduleFrequency;
    dayOfPeriod: number | null;
    hour: number;
    recipients: ScheduleRecipients;
    skipEmpty: boolean;
    isActive: boolean;
}

export interface ScheduleOptions {
    users: { username: string; fullName: string }[];
    roles: { id: number; name: string }[];
    /** The caller manages everyone's schedules (Automation admin area). */
    managesAll: boolean;
}

export type RecipientStatus = 'sent' | 'skipped' | 'failed';

export interface RecipientResult {
    username: string;
    status: RecipientStatus;
    message: string;
}

export interface ScheduleRun {
    id: string;
    at: string;
    scheduleId: string | null;
    scheduleName: string | null;
    outcome: ScheduleRunOutcome;
    result: string | null;
    detail: {
        trigger: string;
        dueAt: string;
        target: string | null;
        results: RecipientResult[];
        left: number;
        problem: string | null;
    };
}

export interface ScheduleRunPage {
    items: ScheduleRun[];
    nextCursor: string | null;
}

/** What a Schedule button on a report or dashboard fills in. */
export interface ScheduleTargetPreset {
    targetKind: ScheduleTarget;
    reportSource: ReportSource | null;
    targetId: string;
    name: string;
}
