'use client';

import React, { useState } from 'react';
import { Button, CircularProgress, IconButton, Menu, MenuItem, Tooltip } from '@mui/material';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import { AppToast } from '@/components/common/AppToast';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { usePermissions } from '@/hooks/usePermissions';
import { exportCutNote } from '@/services/listQuery.service';
import { reportService, type ReportExportFormat } from '@/services/report.service';
import type { ReportWidgetSource } from '@/types/dashboard.types';
import { reportPermissionModule, type ReportDefinition, type ReportModule } from '@/types/report.types';
import { saveBlob } from '@/utils/csvExport';
import { fmtCount } from '@/utils/formats';

/**
 * The Export menu of a report (CRM-441): Excel, CSV or PDF of the report's rows or summary, with its conditions,
 * groupings, related columns and totals, through POST /api/reports/export. One menu for every place a report shows:
 * the report page, each card of the Reports list and each dashboard widget. Shown only with Export on the report's
 * module; the server still checks it and puts in the file only the records the reader's role can view.
 */

export const REPORT_EXPORT_FORMATS: { format: ReportExportFormat; label: string }[] = [
    { format: 'xlsx', label: 'Excel (.xlsx)' },
    { format: 'csv', label: 'CSV (.csv)' },
    { format: 'pdf', label: 'PDF (.pdf)' },
];

/** The definition to export: given, or loaded when the menu is used (a dashboard widget doesn't hold it). */
export type ReportDefinitionSource = ReportDefinition | (() => Promise<ReportDefinition | null>);

/** Loads a dashboard widget's report definition (saved or standard) as the viewer can open it. */
export const widgetDefinition = (source: ReportWidgetSource) => async (): Promise<ReportDefinition | null> =>
    source.kind === 'standard' ? (await reportService.standardOne(source.reportId)).definition : (await reportService.get(source.reportId)).definition;

interface Toast {
    message: string;
    severity: 'success' | 'error' | 'warning';
}

/** The message after an export: how many records went in, and why some were left out. */
export function reportExportMessage(
    kind: ReportDefinition['kind'],
    format: ReportExportFormat,
    file: { rows: number; total: number; limitedBy: 'role' | 'system' | null }
): Toast {
    const cut = file.total > file.rows;
    const note =
        kind !== 'table' || !cut
            ? null
            : format === 'pdf' && file.limitedBy === 'system'
              ? `Only the first ${fmtCount(file.rows)} of ${fmtCount(file.total)} matching records fit in a PDF. Export to Excel for all of them.`
              : exportCutNote({ truncated: cut, total: file.total, limitedBy: file.limitedBy, data: { length: file.rows } as unknown[] }, 'records');
    const done = kind === 'table' ? `Exported ${fmtCount(file.rows)} ${file.rows === 1 ? 'record' : 'records'}.` : 'Exported the summary.';
    return { message: note ? `${done} ${note}` : done, severity: note ? 'warning' : 'success' };
}

export interface ReportExportMenuProps {
    module: ReportModule;
    /** The report's name: the file is named after it. */
    name?: string;
    /** Null when there is nothing to export (a saved report that needs rebuilding): the button is disabled. */
    definition: ReportDefinitionSource | null;
    /** `button` = an outlined Export button (report page); `icon` = a small icon button (list cards, widgets). */
    variant?: 'button' | 'icon';
    disabled?: boolean;
}

export function ReportExportMenu({ module, name, definition, variant = 'button', disabled = false }: ReportExportMenuProps) {
    const { can } = usePermissions();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [exporting, setExporting] = useState(false);
    const [toast, setToast] = useState<Toast | null>(null);
    if (!can(reportPermissionModule(module), 'export')) return null;

    const exportAs = async (format: ReportExportFormat) => {
        setAnchor(null);
        if (!definition) return;
        setExporting(true);
        try {
            const def = typeof definition === 'function' ? await definition() : definition;
            if (!def) {
                setToast({ message: 'This report needs rebuilding before it can be exported. Open it to fix it.', severity: 'error' });
                return;
            }
            const file = await reportService.export({ module, definition: def, format, ...(name ? { name } : {}) });
            if (file.rows === 0) {
                setToast({ message: 'No records match this report, so there is nothing to export.', severity: 'success' });
                return;
            }
            saveBlob(file.blob, file.fileName);
            setToast(reportExportMessage(def.kind, format, file));
        } catch (err) {
            setToast({ message: errorMessage(err, 'Could not export the report. Try again.'), severity: 'error' });
        } finally {
            setExporting(false);
        }
    };

    const off = disabled || exporting || !definition;
    return (
        <>
            {variant === 'button' ? (
                <Button
                    variant="outlined"
                    startIcon={exporting ? <CircularProgress size={14} /> : <FileDownloadOutlinedIcon />}
                    disabled={off}
                    onClick={(e) => setAnchor(e.currentTarget)}
                    aria-haspopup="menu"
                    sx={{ ...secondaryButtonSx, minHeight: 36 }}
                >
                    Export
                </Button>
            ) : (
                <Tooltip title={exporting ? 'Exporting…' : 'Export'}>
                    {/* The span lets the tooltip show while the button is disabled. */}
                    <span>
                        <IconButton
                            size="small"
                            disabled={off}
                            onClick={(e) => setAnchor(e.currentTarget)}
                            aria-label={name ? `Export the report ${name}` : 'Export the report'}
                            aria-haspopup="menu"
                            sx={{
                                width: 32,
                                height: 32,
                                color: 'var(--mui-palette-text-secondary)',
                                '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                            }}
                        >
                            {exporting ? <CircularProgress size={15} aria-label="Exporting" /> : <FileDownloadOutlinedIcon sx={{ fontSize: 18 }} />}
                        </IconButton>
                    </span>
                </Tooltip>
            )}
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
                {REPORT_EXPORT_FORMATS.map((f) => (
                    <MenuItem key={f.format} onClick={() => void exportAs(f.format)}>
                        {f.label}
                    </MenuItem>
                ))}
            </Menu>
            <AppToast
                open={Boolean(toast)}
                message={toast?.message ?? ''}
                severity={toast?.severity}
                onClose={() => setToast(null)}
                autoHideDuration={toast?.severity === 'warning' ? 8000 : 4000}
            />
        </>
    );
}
