'use client';

import React, { useMemo, useState } from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { hintSx } from '@/components/reports/reportUi';
import { getModuleColor } from '@/theme/moduleColors';
import { MAX_WIDGETS, WIDGET_SIZES, WIDGET_VIEWS, type WidgetDto } from '@/types/dashboard.types';
import { widgetTitle } from './DashboardWidget';
import { WidgetDialog, type WidgetDialogResult } from './WidgetDialog';
import { reportModuleColorKey, reportModuleLabel } from '@/types/report.types';

/**
 * A dashboard's widgets while it is being changed (RPT-01): drag a row by its grip to reorder (or pick its Position in
 * the widget dialog), change or remove a widget, add one. Nothing is saved until the page's Save.
 */

const iconButtonSx = {
    width: 32,
    height: 32,
    color: 'var(--mui-palette-text-secondary)',
    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
} as const;

const removeSx = {
    ...iconButtonSx,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
} as const;

const labelOf = <V extends string>(list: { value: V; label: string }[], value: V) => list.find((i) => i.value === value)?.label ?? value;

function place(list: WidgetDto[], { widget, position }: WidgetDialogResult): WidgetDto[] {
    const rest = list.filter((w) => w.id !== widget.id);
    rest.splice(Math.min(Math.max(position, 0), rest.length), 0, widget);
    return rest;
}

export function DashboardEditor({ widgets, onChange }: { widgets: WidgetDto[]; onChange: (widgets: WidgetDto[]) => void }) {
    const [dialog, setDialog] = useState<{ widget?: WidgetDto } | null>(null);
    const byId = useMemo(() => new Map(widgets.map((w) => [w.id, w])), [widgets]);
    const canDrag = widgets.length > 1;
    const { orderedItems, getRowDragProps } = useDragReorder({
        items: widgets,
        canDrag,
        onReorder: (ids) => onChange(ids.flatMap((id) => byId.get(id) ?? [])),
    });
    const full = widgets.length >= MAX_WIDGETS;
    const editingIndex = dialog?.widget ? widgets.findIndex((w) => w.id === dialog.widget!.id) : widgets.length;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
            {widgets.length === 0 && <Typography sx={{ ...hintSx, py: 2 }}>No widgets yet. Add one to show a report on this dashboard.</Typography>}
            {orderedItems.map((widget, idx) => {
                const drag = getRowDragProps(widget);
                const color = widget.report ? getModuleColor(reportModuleColorKey(widget.report.module)) : null;
                return (
                    <Box key={widget.id} ref={drag.ref} sx={{ ...surfaceSx, display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 1, minWidth: 0 }}>
                        <Tooltip title={canDrag ? 'Drag to reorder' : ''}>
                            <Box
                                onPointerDown={canDrag ? drag.onPointerDown : undefined}
                                aria-label={`Drag widget ${idx + 1} to reorder`}
                                sx={{
                                    height: 40,
                                    minWidth: 32,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    borderRadius: '6px',
                                    color: 'var(--mui-palette-text-muted)',
                                    cursor: canDrag ? 'grab' : 'default',
                                    // The grip alone starts a touch drag; a swipe anywhere else still scrolls.
                                    touchAction: canDrag ? 'none' : undefined,
                                    '&:hover': canDrag ? { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } : undefined,
                                }}
                            >
                                {canDrag ? <DragIndicatorIcon sx={{ fontSize: 18 }} /> : <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }}>{idx + 1}.</Typography>}
                            </Box>
                        </Tooltip>
                        {color && <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: color.main }} />}
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography sx={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{widgetTitle(widget)}</Typography>
                            <Typography sx={{ ...hintSx, fontSize: '0.72rem', overflowWrap: 'anywhere' }}>
                                {widget.report ? `${reportModuleLabel(widget.report.module)} · ` : 'Report not available · '}
                                {labelOf(WIDGET_VIEWS, widget.view)} · {labelOf(WIDGET_SIZES, widget.size)}
                            </Typography>
                        </Box>
                        <Tooltip title="Change widget">
                            <IconButton size="small" aria-label={`Change ${widgetTitle(widget)}`} onClick={() => setDialog({ widget })} sx={iconButtonSx}>
                                <EditOutlinedIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </Tooltip>
                        <Tooltip title="Remove widget">
                            <IconButton size="small" aria-label={`Remove ${widgetTitle(widget)}`} onClick={() => onChange(widgets.filter((w) => w.id !== widget.id))} sx={removeSx}>
                                <CloseRoundedIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </Tooltip>
                    </Box>
                );
            })}
            <Box>
                <Tooltip title={full ? `A dashboard can hold at most ${MAX_WIDGETS} widgets.` : ''}>
                    <span>
                        <Button variant="outlined" startIcon={<AddRoundedIcon />} disabled={full} onClick={() => setDialog({})} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                            Add widget
                        </Button>
                    </span>
                </Tooltip>
            </Box>
            {dialog && (
                <WidgetDialog
                    widget={dialog.widget}
                    position={editingIndex}
                    count={dialog.widget ? widgets.length : widgets.length + 1}
                    onSave={(result) => {
                        onChange(place(widgets, result));
                        setDialog(null);
                    }}
                    onClose={() => setDialog(null)}
                />
            )}
        </Box>
    );
}
