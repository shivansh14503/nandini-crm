import { StatusCodes } from 'http-status-codes';
import { logger } from '../../config/logger.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { companySettingsService } from '../company-settings/companySettings.service.js';
import { widgetNarrowing, type PageFilters, type WidgetFiltersDto } from '../dashboards/dashboard.run.js';
import { dashboardService, type ScheduledWidget } from '../dashboards/dashboard.service.js';
import type { WidgetView } from '../dashboards/dashboard.definition.js';
import { exportFileName } from '../exports/listExportFile.js';
import { formatCurrency, formatDate, formatNumber } from '../pdf/format.js';
import { renderReportPdf, type ReportPdfSection } from '../reports/report.pdf.js';
import { chartSummary } from '../reports/report.chart.js';
import { moduleTitle, type ReportDefinition, type ReportModule } from '../reports/report.definition.js';
import { REPORT_QUERIES } from '../reports/report.queries.js';
import { buildReportFile, reportPdfKit, reportPdfSection, reportPdfSubtitle, reportService, type ReportPdfKit } from '../reports/report.service.js';
import { canDo } from '../shared/accessControl.js';
import { DASHBOARD_LIST_ROWS, type ReportSource, type ScheduleFormat, type ScheduleTarget } from './schedule.core.js';

/**
 * The file a scheduled email carries (RPT-04): the schedule names the report or dashboard as its owner opens it, and
 * each recipient's file is run as that recipient (only the records they can see, their export limit).
 */

export interface ScheduleTargetRef {
    targetKind: ScheduleTarget;
    reportSource: ReportSource | null;
    targetId: string;
}

export type ResolvedTarget =
    | { kind: 'report'; name: string; module: ReportModule; definition: ReportDefinition }
    | { kind: 'dashboard'; name: string; widgets: ScheduledWidget[] };

/** The report or dashboard as `owner` opens it; null when it was deleted or isn't open to them any more. */
export async function resolveTarget(ref: ScheduleTargetRef, owner: AuthUser): Promise<ResolvedTarget | null> {
    if (ref.targetKind === 'dashboard') {
        try {
            const dashboard = await dashboardService.scheduleWidgets(ref.targetId, owner);
            return { kind: 'dashboard', name: dashboard.name, widgets: dashboard.widgets };
        } catch (err) {
            if (err instanceof HttpError && err.statusCode === 404) return null;
            throw err;
        }
    }
    if (ref.reportSource === 'standard') {
        const report = reportService.standard(owner).find((r) => r.id === ref.targetId);
        return report ? { kind: 'report', name: report.name, module: report.module, definition: report.definition } : null;
    }
    const [report] = await reportService.openable([ref.targetId], owner);
    return report?.definition ? { kind: 'report', name: report.name, module: report.module, definition: report.definition } : null;
}

export const FORMAT_LABELS: Readonly<Record<ScheduleFormat, string>> = { pdf: 'PDF', xlsx: 'Excel', csv: 'CSV' };

export type RecipientFile =
    | { ok: true; data: Buffer; fileName: string; mimeType: string; empty: boolean; details: string }
    | { ok: false; reason: string };

const count = (n: number, one: string, many: string) => `${formatNumber(n, 0)} ${n === 1 ? one : many}`;

/** The recipient's file, or why they get none (no right on the module). Throws when the report can't run. */
export async function buildRecipientFile(target: ResolvedTarget, format: ScheduleFormat, recipient: AuthUser): Promise<RecipientFile> {
    if (target.kind === 'dashboard') return dashboardFile(target, recipient);
    const permissionModule = REPORT_QUERIES[target.module].permissionModule;
    if (!canDo(recipient, permissionModule, 'export')) return { ok: false, reason: `No Export right on ${moduleTitle(target.module)}` };
    const file = await buildReportFile(target.module, target.definition, target.name, format, recipient);
    const what =
        target.definition.kind === 'table'
            ? `${count(file.total, 'record', 'records')}${file.rows < file.total ? `, the first ${formatNumber(file.rows, 0)} in the file` : ''}`
            : `summary, ${count(file.rows, 'line', 'lines')}`;
    return { ok: true, data: file.data, fileName: file.fileName, mimeType: file.mimeType, empty: file.empty, details: `${target.name} (${FORMAT_LABELS[format]}, ${what}).` };
}

/** Who reads the file, the names of the people in it, and how days are written. */
type Reader = Pick<ReportPdfKit, 'formats' | 'user'> & { ctx: Pick<ReportPdfKit['ctx'], 'userNames'> };

/**
 * What a widget is narrowed to by itself, to stand after its name: whose records, and the days with the date they go by.
 * Without them, a figure of one person or of tomorrow would read as everybody's of all time. Pure.
 */
export function narrowedTo(people: PageFilters['people'], { people: narrowed, period }: WidgetFiltersDto, { ctx, formats, user }: Reader): string[] {
    const name = (username: string) => ctx.userNames.get(username.toLowerCase()) ?? username;
    const day = (value: string) => formatDate(value, formats);
    const said: string[] = [];
    if (narrowed) said.push(people.kind === 'user' ? name(people.username) : people.kind === 'team' ? `${name(user.username)} and their team` : name(user.username));
    if (period) said.push(`${period.from === period.to ? day(period.from) : `${day(period.from)} – ${day(period.to)}`} by ${period.label}`);
    return said;
}

/** A widget as a PDF section, the way the dashboard shows it (with the people and period it was given itself); `empty` when its report matched no record. */
async function widgetSection(widget: ScheduledWidget, kit: ReportPdfKit): Promise<{ section: ReportPdfSection; empty: boolean }> {
    const noteOnly = (note: string) => ({ section: { heading: widget.title, note, columns: [], rows: [] }, empty: true });
    const report = widget.report;
    if (!report) return noteOnly('What this dashlet shows was deleted, or isn’t open to the dashboard’s owner any more.');
    const { module } = report;
    if (!canDo(kit.user, REPORT_QUERIES[module].permissionModule, 'list')) return noteOnly(`Not included: you can’t view ${moduleTitle(module)}.`);

    // As on the dashboard: a chart widget of a report with nothing to plot (a table report without "Chart by") shows its list.
    const view: WidgetView = widget.view === 'chart' && !chartSummary(report.definition) ? 'list' : widget.view;
    try {
        const { definition, narrow, filters } = await widgetNarrowing(report, widget.filters, kit.user);
        const heading = [widget.title, ...narrowedTo(widget.filters.people, filters, kit)].join(' · ');
        if (view === 'number') {
            const part = await reportPdfSection(module, definition, kit, { table: false, chart: false, narrow });
            const summary = part.summary;
            const measure = summary?.measures[0];
            const records = summary ? summary.total.count : part.total;
            const value = measure
                ? summary!.total.values[0] === null
                    ? '–'
                    : measure.money
                      ? formatCurrency(summary!.total.values[0], 'INR', kit.formats)
                      : formatNumber(summary!.total.values[0], 2, kit.formats)
                : formatNumber(records, 0, kit.formats);
            return { section: { heading, stat: { label: measure ? measure.label : records === 1 ? 'record' : 'records', value }, columns: [], rows: [] }, empty: records === 0 };
        }
        if (view === 'chart') {
            const part = await reportPdfSection(module, definition, kit, { chart: true, table: false, narrow });
            return { section: { ...part.section, heading }, empty: (part.summary ? part.summary.total.count : part.total) === 0 };
        }
        const part = await reportPdfSection(module, definition, kit, { chart: false, maxRows: widget.rows ?? DASHBOARD_LIST_ROWS, narrow });
        return { section: { ...part.section, heading }, empty: part.summary ? part.summary.total.count === 0 : part.total === 0 };
    } catch (err) {
        // Narrowed to somebody whose numbers this reader may not look at.
        if (err instanceof HttpError && err.statusCode === StatusCodes.FORBIDDEN) return noteOnly('Not included: it is about somebody whose numbers aren’t open to you.');
        // What the CRM says itself is meant for readers; anything else is for whoever looks after the server.
        if (err instanceof HttpError) return noteOnly(`Could not run this dashlet’s report: ${err.message}`);
        logger.error({ dashlet: widget.title, module, err: (err as Error).message }, 'A dashlet of a scheduled dashboard could not be run');
        return noteOnly('Could not run this dashlet’s report.');
    }
}

async function dashboardFile(target: Extract<ResolvedTarget, { kind: 'dashboard' }>, recipient: AuthUser): Promise<RecipientFile> {
    const [kit, logo] = await Promise.all([reportPdfKit(recipient), companySettingsService.logoDataUri()]);
    const parts: { section: ReportPdfSection; empty: boolean }[] = [];
    // One widget at a time: each runs its report against the database.
    for (const widget of target.widgets) parts.push(await widgetSection(widget, kit));
    const data = await renderReportPdf({
        title: target.name,
        subtitle: reportPdfSubtitle(kit, 'Dashboard'),
        sections: parts.length ? parts.map((p) => p.section) : [{ note: 'This dashboard has no dashlets that a file can hold.', columns: [], rows: [] }],
        logoDataUri: logo.dataUri,
    });
    return {
        ok: true,
        data,
        fileName: exportFileName(target.name, 'pdf'),
        mimeType: 'application/pdf',
        empty: parts.every((p) => p.empty),
        details: `${target.name} (PDF, ${count(target.widgets.length, 'dashlet', 'dashlets')}).`,
    };
}
