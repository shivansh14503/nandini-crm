/**
 * Pure rules of Admin › Jobs Monitor (SYS-02): job and schedule wording, paging across BullMQ lists and when the
 * "workers not running" alert goes out. No Redis, no BullMQ; jobs.service.ts and jobs.watch.ts use them.
 */

/** The job lists of a queue, as the page names them. */
export const JOB_STATES = ['failed', 'waiting', 'active', 'delayed', 'completed'] as const;
export type JobState = (typeof JOB_STATES)[number];

export const JOB_PAGE_SIZE = 20;
/** Lines of a failed job's stack trace the page shows. */
export const STACK_LINES = 8;
/** No worker beat for this long (with Redis up) rings the Monitoring admins' bell. */
export const WORKERS_DOWN_ALERT_MS = 3 * 60 * 1000;

export interface JobCounts {
    waiting: number;
    active: number;
    delayed: number;
    failed: number;
    completed: number;
}

/** BullMQ's raw counts as the page's five: waiting is the wait list (a paused queue keeps its jobs there) and prioritized jobs. Pure. */
export function jobCounts(raw: Record<string, number | undefined>): JobCounts {
    const n = (key: string) => raw[key] ?? 0;
    return { waiting: n('wait') + n('prioritized'), active: n('active'), delayed: n('delayed'), failed: n('failed'), completed: n('completed') };
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `10 seconds`, `1 minute`, `15 minutes`, `2 hours`, `1 day`. Pure. */
export function everyText(ms: number): string {
    const units: [number, string][] = [
        [24 * 60 * 60 * 1000, 'day'],
        [60 * 60 * 1000, 'hour'],
        [60 * 1000, 'minute'],
        [1000, 'second'],
    ];
    for (const [size, unit] of units) {
        if (ms >= size && ms % size === 0) {
            const count = ms / size;
            return `${count} ${unit}${count === 1 ? '' : 's'}`;
        }
    }
    return `${ms} ms`;
}

const NUMBER = /^\d{1,2}$/;
const STEP = /^\*\/(\d{1,2})$/;

/**
 * A job scheduler's repeat in words: `Every 10 seconds`, `Daily at 00:15`, `Every 15 minutes`, otherwise the cron
 * pattern itself (`Cron 0 9-19 * * 1-6`). The time zone is added when it has one. Pure.
 */
export function scheduleText(schedule: { every?: number | null; pattern?: string | null; tz?: string | null }): string {
    if (schedule.every) return `Every ${everyText(schedule.every)}`;
    const pattern = schedule.pattern?.trim();
    if (!pattern) return 'Once';
    const zone = schedule.tz ? ` (${schedule.tz})` : '';
    const parts = pattern.split(/\s+/);
    if (parts.length === 5) {
        const [minute, hour, dom, month, dow] = parts;
        const everyDay = dom === '*' && month === '*' && dow === '*';
        if (everyDay && NUMBER.test(minute) && NUMBER.test(hour)) return `Daily at ${pad(Number(hour))}:${pad(Number(minute))}${zone}`;
        const step = STEP.exec(minute);
        if (everyDay && hour === '*' && step) return `Every ${everyText(Number(step[1]) * 60 * 1000)}`;
    }
    return `Cron ${pattern}${zone}`;
}

/** The last attempt's stack trace, cut to STACK_LINES lines; '' when there is none. Pure. */
export function stackHead(stacktrace: readonly string[] | null | undefined): string {
    const last = stacktrace?.at(-1);
    if (!last) return '';
    return last.split('\n').slice(0, STACK_LINES).join('\n');
}

/** One BullMQ list behind a page of jobs (BullMQ type, how many it holds). */
export interface ListSegment {
    type: string;
    count: number;
}

/**
 * Which ranges of which lists make up rows [start, start + size) of the lists read one after another (BullMQ pages
 * each list on its own). Pure.
 */
export function pageRanges(segments: readonly ListSegment[], start: number, size: number): { type: string; start: number; end: number }[] {
    const ranges: { type: string; start: number; end: number }[] = [];
    let offset = 0;
    let from = start;
    let left = size;
    for (const segment of segments) {
        if (left <= 0) break;
        const segmentEnd = offset + segment.count;
        if (from < segmentEnd) {
            const localStart = from - offset;
            const take = Math.min(left, segment.count - localStart);
            ranges.push({ type: segment.type, start: localStart, end: localStart + take - 1 });
            left -= take;
            from += take;
        }
        offset = segmentEnd;
    }
    return ranges;
}

/**
 * Where the watch stands after a check: `ok` (a worker beats), `waiting` (no beat, still inside WORKERS_DOWN_ALERT_MS
 * of the outage) or `alert` (no beat for longer: ring the bell; the watch claims it once per outage). Pure.
 */
export function workersDownStep(input: { liveWorkers: number; downSince: Date | null; now: Date }): 'ok' | 'waiting' | 'alert' {
    if (input.liveWorkers > 0) return 'ok';
    if (!input.downSince || input.now.getTime() - input.downSince.getTime() < WORKERS_DOWN_ALERT_MS) return 'waiting';
    return 'alert';
}
