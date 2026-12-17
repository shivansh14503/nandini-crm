'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Box, ButtonBase, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import DragIndicatorRoundedIcon from '@mui/icons-material/DragIndicatorRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import WidthNormalOutlinedIcon from '@mui/icons-material/WidthNormalOutlined';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { hintSx } from '@/components/reports/reportUi';
import { isReportSource, MAX_WIDGETS, WIDGET_SIZES, type WidgetDto, type WidgetSize } from '@/types/dashboard.types';
import { DashboardWidget, SIZE_COLUMNS, widgetSpan, widgetTitle } from './DashboardWidget';
import { widgetIconButtonSx } from './WidgetCard';

/**
 * A dashboard's widgets on their 12-column grid (RPT-01; CRM-594). While the dashboard is being changed the same
 * grid is the editor: a widget is dragged by its grip to another place (Alt + arrow keys from the keyboard), resized
 * by dragging its right edge or from its width menu, changed and removed, all where it will show. Nothing is saved
 * until the page's Save.
 *
 * Locks (CRM-596): an admin changing a role dashboard locks the widgets everyone must keep; someone arranging that
 * dashboard for themselves can move and resize a locked widget, not change or remove it.
 */

const gridSx = { display: 'grid', gridTemplateColumns: 'repeat(12, minmax(0, 1fr))', gap: { xs: 1.5, md: 2 }, minWidth: 0 } as const;

export function DashboardGrid({ widgets }: { widgets: WidgetDto[] }) {
    return (
        <Box sx={gridSx}>
            {widgets.map((widget, index) => (
                <Box key={widget.id} data-widget-cell sx={{ gridColumn: widgetSpan(widget.size), minWidth: 0 }}>
                    <DashboardWidget widget={widget} index={index} />
                </Box>
            ))}
        </Box>
    );
}

// ── Customize ────────────────────────────────────────────────────────────────

const removeButtonSx = { ...widgetIconButtonSx, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } } as const;
const lockedButtonSx = { ...widgetIconButtonSx, color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } as const;

/** What the editor's lock does: `set` for the admin who locks a role dashboard's widgets, `obey` for someone arranging it for themselves. */
export type WidgetLocks = 'set' | 'obey' | 'none';

/** The width nearest to `columns` of the grid's twelve. */
const nearestSize = (columns: number): WidgetSize =>
    WIDGET_SIZES.reduce((best, { value }) => (Math.abs(SIZE_COLUMNS[value] - columns) < Math.abs(SIZE_COLUMNS[best] - columns) ? value : best), WIDGET_SIZES[0].value);

function WidthMenu({ title, size, onChange }: { title: string; size: WidgetSize; onChange: (size: WidgetSize) => void }) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    return (
        <>
            <Tooltip title="Width">
                <IconButton size="small" aria-label={`Width of ${title}`} aria-haspopup="menu" onClick={(e) => setAnchor(e.currentTarget)} sx={widgetIconButtonSx}>
                    <WidthNormalOutlinedIcon sx={{ fontSize: 18 }} />
                </IconButton>
            </Tooltip>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
                {WIDGET_SIZES.map((option) => (
                    <MenuItem
                        key={option.value}
                        selected={option.value === size}
                        onClick={() => {
                            setAnchor(null);
                            onChange(option.value);
                        }}
                        sx={{ fontSize: '0.84rem' }}
                    >
                        <ListItemIcon sx={{ minWidth: 28 }}>{option.value === size && <CheckRoundedIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)' }} />}</ListItemIcon>
                        {option.label}
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
}

interface EditableWidgetProps {
    widget: WidgetDto;
    index: number;
    /** More than one widget: it can be moved. */
    movable: boolean;
    locks: WidgetLocks;
    gridRef: React.RefObject<HTMLDivElement | null>;
    onMove: (by: -1 | 1) => void;
    onResize: (size: WidgetSize) => void;
    onLock: (locked: boolean) => void;
    onEdit: () => void;
    onRemove: () => void;
}

const gripId = (widgetId: string) => `dashboard-widget-grip-${widgetId}`;

function EditableWidget({ widget, index, movable, locks, gridRef, onMove, onResize, onLock, onEdit, onRemove }: EditableWidgetProps) {
    const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: widget.id, disabled: !movable });
    const title = widgetTitle(widget);
    // The admin's widget on someone's own arrangement: it stays, as the admin made it.
    const pinned = locks === 'obey' && widget.locked;

    const moveByKey = (e: React.KeyboardEvent) => {
        if (!e.altKey || !movable) return;
        const by = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
        if (by === 0) return;
        e.preventDefault();
        onMove(by);
    };

    // The right edge follows the pointer and snaps to the nearest width of the grid.
    const resize = (e: React.PointerEvent<HTMLDivElement>) => {
        const handle = e.currentTarget;
        if (!handle.hasPointerCapture(e.pointerId)) return;
        const grid = gridRef.current?.getBoundingClientRect();
        const left = handle.parentElement?.getBoundingClientRect().left;
        if (!grid || left === undefined || grid.width === 0) return;
        const next = nearestSize(((e.clientX - left) / grid.width) * 12);
        if (next !== widget.size) onResize(next);
    };

    const tools = (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
            {movable && (
                <Tooltip title="Drag to move (or Alt + arrow keys)">
                    <IconButton
                        id={gripId(widget.id)}
                        ref={setActivatorNodeRef}
                        size="small"
                        aria-label={`Move ${title}. Drag it, or press Alt and an arrow key.`}
                        {...listeners}
                        onKeyDown={moveByKey}
                        // The grip alone starts a touch drag; a swipe anywhere else still scrolls.
                        sx={{ ...widgetIconButtonSx, cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
                    >
                        <DragIndicatorRoundedIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                </Tooltip>
            )}
            <WidthMenu title={title} size={widget.size} onChange={onResize} />
            {locks === 'set' && (
                <Tooltip title={widget.locked ? 'Locked: everyone in the roles keeps this widget. Unlock' : 'Lock: everyone in the roles keeps this widget'}>
                    <IconButton size="small" aria-label={`Lock ${title} for everyone`} aria-pressed={widget.locked} onClick={() => onLock(!widget.locked)} sx={widget.locked ? lockedButtonSx : widgetIconButtonSx}>
                        {widget.locked ? <LockOutlinedIcon sx={{ fontSize: 18 }} /> : <LockOpenOutlinedIcon sx={{ fontSize: 18 }} />}
                    </IconButton>
                </Tooltip>
            )}
            {pinned ? (
                <Tooltip title="Locked by your admin: you can move and resize it">
                    <Box role="img" aria-label={`${title} is locked by your admin`} tabIndex={0} sx={{ ...widgetIconButtonSx, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--mui-palette-text-muted)' }}>
                        <LockOutlinedIcon sx={{ fontSize: 18 }} />
                    </Box>
                </Tooltip>
            ) : (
                <>
                    {isReportSource(widget.source) && (
                        <Tooltip title="Change widget">
                            <IconButton size="small" aria-label={`Change ${title}`} onClick={onEdit} sx={widgetIconButtonSx}>
                                <EditOutlinedIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </Tooltip>
                    )}
                    <Tooltip title="Remove widget">
                        <IconButton size="small" aria-label={`Remove ${title}`} onClick={onRemove} sx={removeButtonSx}>
                            <CloseRoundedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                    </Tooltip>
                </>
            )}
        </Box>
    );

    return (
        <Box
            ref={setNodeRef}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            sx={{
                gridColumn: widgetSpan(widget.size),
                position: 'relative',
                minWidth: 0,
                borderRadius: '12px',
                outline: '2px dashed var(--mui-palette-primary-softBorder)',
                outlineOffset: 2,
                zIndex: isDragging ? 2 : 'auto',
                opacity: isDragging ? 0.85 : 1,
                boxShadow: isDragging ? '0 18px 40px -12px rgb(var(--crm-accent-rgb) / 0.45)' : 'none',
            }}
        >
            <DashboardWidget widget={widget} index={index} tools={tools} />
            {/* The edge is dragged on a laptop, where widths differ; the width menu does the same everywhere. */}
            <Box
                aria-hidden
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={resize}
                sx={{
                    display: { xs: 'none', md: 'flex' },
                    position: 'absolute',
                    top: 12,
                    bottom: 12,
                    right: -7,
                    width: 14,
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'ew-resize',
                    touchAction: 'none',
                    '&::after': { content: '""', width: 4, height: 40, maxHeight: '60%', borderRadius: '2px', backgroundColor: 'var(--mui-palette-border-strong)', transition: 'background-color 0.15s ease, height 0.15s ease' },
                    '&:hover::after, &:active::after': { backgroundColor: 'var(--mui-palette-primary-main)', height: 56 },
                }}
            />
        </Box>
    );
}

export function DashboardGridEditor({
    widgets,
    locks,
    onChange,
    onEdit,
    onAdd,
}: {
    widgets: WidgetDto[];
    locks: WidgetLocks;
    onChange: (widgets: WidgetDto[]) => void;
    /** Opens the Change widget dialog for a report widget. */
    onEdit: (widget: WidgetDto) => void;
    /** Opens the widget library. */
    onAdd: () => void;
}) {
    const gridRef = useRef<HTMLDivElement | null>(null);
    // A few pixels of movement before a drag starts, so pressing the grip doesn't count as one.
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
    // The grip to give focus back to once a keyboard move has put its widget in the new place.
    const [refocus, setRefocus] = useState<string | null>(null);
    useEffect(() => {
        if (refocus) document.getElementById(gripId(refocus))?.focus();
    }, [refocus, widgets]);

    const move = (from: number, to: number) => {
        if (to < 0 || to >= widgets.length || from === to) return;
        onChange(arrayMove(widgets, from, to));
    };
    const onDragEnd = ({ active, over }: DragEndEvent) => {
        setRefocus(null);
        if (!over || active.id === over.id) return;
        move(
            widgets.findIndex((w) => w.id === active.id),
            widgets.findIndex((w) => w.id === over.id)
        );
    };
    const update = (id: string, patch: Partial<WidgetDto>) => onChange(widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
    const full = widgets.length >= MAX_WIDGETS;

    return (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={widgets.map((w) => w.id)} strategy={rectSortingStrategy}>
                <Box ref={gridRef} sx={gridSx}>
                    {widgets.map((widget, index) => (
                        <EditableWidget
                            key={widget.id}
                            widget={widget}
                            index={index}
                            movable={widgets.length > 1}
                            locks={locks}
                            gridRef={gridRef}
                            onMove={(by) => {
                                setRefocus(widget.id);
                                move(index, index + by);
                            }}
                            onResize={(size) => update(widget.id, { size })}
                            onLock={(locked) => update(widget.id, { locked })}
                            onEdit={() => onEdit(widget)}
                            onRemove={() => onChange(widgets.filter((w) => w.id !== widget.id))}
                        />
                    ))}
                    <Tooltip title={full ? `A dashboard can hold at most ${MAX_WIDGETS} widgets.` : ''}>
                        <Box sx={{ gridColumn: { xs: 'span 12', sm: widgets.length === 0 ? 'span 12' : 'span 6', md: widgets.length === 0 ? 'span 12' : 'span 4' }, minWidth: 0, display: 'flex' }}>
                            <ButtonBase
                                disabled={full}
                                onClick={onAdd}
                                sx={{
                                    flex: 1,
                                    minHeight: widgets.length === 0 ? 200 : 140,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 0.75,
                                    p: 2,
                                    borderRadius: '12px',
                                    border: '2px dashed var(--mui-palette-border-strong)',
                                    color: 'var(--mui-palette-text-secondary)',
                                    transition: 'all 0.15s ease',
                                    '&:hover, &:focus-visible': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                                    '&.Mui-disabled': { opacity: 0.55 },
                                }}
                            >
                                <AddRoundedIcon sx={{ fontSize: 26 }} />
                                <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'inherit' }}>{widgets.length === 0 ? 'Add your first widget' : 'Add widget'}</Typography>
                                <Typography sx={{ ...hintSx, fontSize: '0.74rem', textAlign: 'center' }}>Your day, your work and any report, from the widget library.</Typography>
                            </ButtonBase>
                        </Box>
                    </Tooltip>
                </Box>
            </SortableContext>
        </DndContext>
    );
}
