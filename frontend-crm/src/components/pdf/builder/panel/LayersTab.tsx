'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import CropPortraitOutlinedIcon from '@mui/icons-material/CropPortraitOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import UnfoldLessRoundedIcon from '@mui/icons-material/UnfoldLessRounded';
import UnfoldMoreRoundedIcon from '@mui/icons-material/UnfoldMoreRounded';
import ViewWeekOutlinedIcon from '@mui/icons-material/ViewWeekOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import RuleRoundedIcon from '@mui/icons-material/RuleRounded';
import SyncRoundedIcon from '@mui/icons-material/SyncRounded';
import WebAssetOutlinedIcon from '@mui/icons-material/WebAssetOutlined';
import { BANDS, BLOCK_LABELS, blockName, hasShowRule, isLocked, renderBlockContent, sectionName, type Band, type Block, type Column, type Section, type ShowRule } from '@/lib/pdf-document';
import { describeShowRule, useShowRuleFields } from './ShowRuleField';
import { DragHandle } from '@/components/settings/form-customization/builderUi';
import { BLOCK_ICONS } from '../blockMeta';
import { markOnCanvas, scrollCanvasTo, scrollInside } from '../canvas/canvasDom';
import { useMergedRef } from '../canvas/cssToStyle';
import { DRAG_GRIP_ATTR, useActiveDrag, useDropTarget, type DragSource, type DropZone } from '../dnd/BuilderDnd';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { BAND_LABELS, findBlock, findColumn, type Selection } from '../state/docOps';
import { isTyping } from '../state/keyboard';
import { useSelectionActions } from '../state/useSelectionActions';
import { RenameInput } from './RenameInput';

/**
 * "Layers" tab (CRM-403): the page as an outline of header / body / footer → sections → columns → blocks. A row
 * selects its item on the page, drags to move it (the same drag and drop as on the page: sections between bands,
 * blocks between columns), and renames it. A section with one column lists its blocks directly, and so does a
 * Columns block (CRM-404), whose columns and blocks are listed under it.
 */

interface TreeApi {
    collapsed: ReadonlySet<string>;
    toggle: (key: string) => void;
    /** Id of the section / block whose name is being typed. */
    renaming: string | null;
    setRenaming: (id: string | null) => void;
}

const TreeContext = createContext<TreeApi | null>(null);
const useTree = (): TreeApi => useContext(TreeContext) as TreeApi;

const bandKey = (band: Band): string => `band:${band}`;
const INDENT = 14;
const indentOf = (depth: number): number => 6 + depth * INDENT;

/** Where a dragged item would land, drawn between rows. */
function InsertLine({ depth }: { depth: number }) {
    return (
        <Box aria-hidden sx={{ position: 'relative', height: 0 }}>
            <Box sx={{ position: 'absolute', left: indentOf(depth) + 20, right: 8, top: -1.5, height: 3, borderRadius: 2, backgroundColor: 'var(--mui-palette-primary-main)', pointerEvents: 'none', zIndex: 2 }} />
        </Box>
    );
}

function EmptyRow({ depth, text }: { depth: number; text: string }) {
    return <Typography sx={{ pl: `${indentOf(depth) + 46}px`, pr: 1, py: 0.5, fontSize: '0.72rem', fontStyle: 'italic', color: 'var(--mui-palette-text-muted)' }}>{text}</Typography>;
}

function RowAction({ title, onClick, danger, children }: { title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
    return (
        <Tooltip title={title} arrow>
            <IconButton
                size="small"
                aria-label={title}
                tabIndex={-1}
                {...noDrag}
                onClick={(e) => {
                    e.stopPropagation();
                    onClick();
                }}
                sx={{
                    width: 26,
                    height: 26,
                    borderRadius: '6px',
                    color: 'var(--crm-text-blue-700)',
                    '&:hover': danger ? { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } : { backgroundColor: 'var(--mui-palette-background-paper)' },
                }}
            >
                {children}
            </IconButton>
        </Tooltip>
    );
}

type DragListeners = ReturnType<typeof useDraggable>['listeners'];

/** A row is dragged by pointer and touch; its keys walk the outline, so dnd-kit's keyboard drag stays off (Alt + arrows move the item). */
const pointerOnly = (listeners: DragListeners): object => ({ onPointerDown: listeners?.onPointerDown, onTouchStart: listeners?.onTouchStart });

/** Keeps a press on a button in a row from dragging the row. */
const noDrag = { onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(), onTouchStart: (e: React.SyntheticEvent) => e.stopPropagation() };

/** The buttons on the selected row; with several rows selected, Duplicate and Delete act on all of them. */
function RowActions({ canDuplicate, onRename }: { canDuplicate?: boolean; onRename?: () => void }) {
    const { setPanelTab } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const actions = useSelectionActions();
    const several = actions.count > 1;
    // Locked (CRM-430): no rename or delete; inside something locked, no duplicate or lock either.
    const lock = actions.lock;
    return (
        <Box sx={{ display: 'flex', flexShrink: 0 }}>
            <RowAction title="Settings" onClick={() => setPanelTab('styling')}>
                <TuneRoundedIcon sx={{ fontSize: 16 }} />
            </RowAction>
            {onRename && !several && !lock && (
                <RowAction title="Rename (F2)" onClick={onRename}>
                    <EditOutlinedIcon sx={{ fontSize: 15 }} />
                </RowAction>
            )}
            {canDuplicate && !readOnly && lock !== 'inherited' && (
                <RowAction title={several ? `Duplicate ${actions.label} (Ctrl+D)` : 'Duplicate (Ctrl+D)'} onClick={actions.duplicate}>
                    <ContentCopyOutlinedIcon sx={{ fontSize: 14 }} />
                </RowAction>
            )}
            {canDuplicate && !readOnly && lock !== 'inherited' && (
                <RowAction title={lock === 'own' ? 'Unlock' : 'Lock'} onClick={actions.toggleLock}>
                    {lock === 'own' ? <LockOpenOutlinedIcon sx={{ fontSize: 15 }} /> : <LockOutlinedIcon sx={{ fontSize: 15 }} />}
                </RowAction>
            )}
            {!readOnly && !lock && (
                <RowAction title={several ? `Delete ${actions.label}` : 'Delete'} danger onClick={actions.remove}>
                    <DeleteOutlineRoundedIcon sx={{ fontSize: 16 }} />
                </RowAction>
            )}
        </Box>
    );
}

interface RowProps {
    depth: number;
    label: string;
    /** Quieter text after the label ("2 columns", "55%"). */
    detail?: string;
    icon: React.ReactNode;
    /** What the row selects on the page; a band selects nothing. */
    selection?: Selection;
    /** The row's key in the collapsed set; a row without one has nothing under it. */
    openKey?: string;
    /** The name an admin gave the item ('' when none): set on rows that can be renamed. */
    name?: string;
    canDuplicate?: boolean;
    /** Drag wiring of a row that can be moved. */
    drag?: { setNodeRef: (node: HTMLElement | null) => void; listeners: DragListeners; dragging: boolean };
    /** Something is being dragged onto the row. */
    dropHere?: boolean;
    marks?: React.ReactNode;
    /** Locked, or in something locked (CRM-430): its grip doesn't drag. */
    frozen?: boolean;
}

function Row({ depth, label, detail, icon, selection, openKey, name, canDuplicate, drag, dropHere, marks, frozen }: RowProps) {
    const { selection: current, also, select, toggleSelect } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const { collapsed, toggle, renaming, setRenaming } = useTree();
    const active = useActiveDrag();
    const ref = useRef<HTMLDivElement | null>(null);
    const selected = Boolean(selection && current?.kind === selection.kind && current.id === selection.id);
    /** Selected along with the row clicked last (Shift / Ctrl + click), which carries the actions. */
    const alsoSelected = Boolean(selection && also.some((item) => item.kind === selection.kind && item.id === selection.id));
    const open = openKey ? !collapsed.has(openKey) : undefined;
    const renameable = name !== undefined && !readOnly;
    const typing = Boolean(selection && renaming === selection.id && renameable);

    // The row of the item selected on the page comes into view (only the outline scrolls, never the window).
    useEffect(() => {
        if (selected && ref.current) scrollInside(ref.current, ref.current.closest<HTMLElement>('[role="tree"]'), 8);
    }, [selected]);

    const setRef = useCallback(
        (node: HTMLDivElement | null) => {
            ref.current = node;
            drag?.setNodeRef(node);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps -- dnd-kit's setNodeRef is stable
        [drag?.setNodeRef],
    );

    return (
        <Box
            ref={setRef}
            role="treeitem"
            aria-level={depth + 1}
            aria-selected={selection ? selected || alsoSelected : undefined}
            aria-expanded={open}
            aria-label={label}
            tabIndex={selected || (!current && depth === 0 && openKey === bandKey('header')) ? 0 : -1}
            data-open-key={openKey}
            data-rename-id={renameable && selection ? selection.id : undefined}
            {...(typing || !drag ? {} : pointerOnly(drag.listeners))}
            onClick={(e) => {
                if (!selection) {
                    if (openKey) toggle(openKey);
                    return;
                }
                if (e.shiftKey || e.ctrlKey || e.metaKey) {
                    toggleSelect(selection);
                    return;
                }
                select(selection);
                scrollCanvasTo(selection);
            }}
            onDoubleClick={() => renameable && selection && setRenaming(selection.id)}
            onMouseEnter={() => selection && !active && markOnCanvas(selection)}
            onMouseLeave={() => markOnCanvas(null)}
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.25,
                minHeight: 34,
                pl: `${indentOf(depth)}px`,
                pr: 0.5,
                mx: 0.5,
                borderRadius: '6px',
                cursor: 'pointer',
                userSelect: 'none',
                opacity: drag?.dragging ? 0.4 : 1,
                color: selected || alsoSelected ? 'var(--crm-text-blue-900)' : 'var(--crm-slate-700)',
                backgroundColor: selected || alsoSelected ? 'var(--mui-palette-primary-soft)' : dropHere ? 'var(--mui-palette-background-hover)' : 'transparent',
                outline: dropHere ? '1px dashed var(--crm-blue-300)' : 'none',
                outlineOffset: -1,
                '&:hover': selected || alsoSelected ? {} : { backgroundColor: 'var(--mui-palette-background-hover)' },
                '&:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)', outlineOffset: -2 },
            }}
        >
            {openKey ? (
                <IconButton
                    size="small"
                    aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
                    tabIndex={-1}
                    {...noDrag}
                    onClick={(e) => {
                        e.stopPropagation();
                        toggle(openKey);
                    }}
                    sx={{ width: 22, height: 22, flexShrink: 0, color: 'inherit' }}
                >
                    <ChevronRightRoundedIcon sx={{ fontSize: 18, transition: 'transform 120ms', transform: open ? 'rotate(90deg)' : 'none' }} />
                </IconButton>
            ) : (
                <Box sx={{ width: 22, flexShrink: 0 }} />
            )}
            {drag ? (
                <Box {...{ [DRAG_GRIP_ATTR]: '' }} sx={{ display: 'flex', flexShrink: 0 }}>
                    <DragHandle disabled={readOnly || frozen} title={readOnly ? undefined : frozen ? 'Locked' : 'Drag to move'} />
                </Box>
            ) : (
                <Box sx={{ width: 22, flexShrink: 0 }} />
            )}
            <Box sx={{ display: 'flex', flexShrink: 0, color: selected ? 'var(--crm-text-blue-700)' : 'var(--mui-palette-text-secondary)', '& svg': { fontSize: 16 } }}>{icon}</Box>
            {typing && selection ? (
                <RenameInput
                    selection={selection}
                    name={name ?? ''}
                    placeholder={label}
                    onDone={() => {
                        setRenaming(null);
                        // Back to the row, so the arrow keys and F2 keep working.
                        ref.current?.focus();
                    }}
                />
            ) : (
                <Typography noWrap title={label} sx={{ flex: 1, minWidth: 0, pl: 0.5, fontSize: '0.8rem', fontWeight: selected || depth === 0 ? 700 : 500 }}>
                    {label}
                    {detail && (
                        <Box component="span" sx={{ ml: 0.75, fontSize: '0.7rem', fontWeight: 500, color: 'var(--mui-palette-text-muted)' }}>
                            {detail}
                        </Box>
                    )}
                </Typography>
            )}
            {!typing && marks}
            {selected && !typing && selection && <RowActions canDuplicate={canDuplicate} onRename={renameable ? () => setRenaming(selection.id) : undefined} />}
        </Box>
    );
}

// ─── Blocks ─────────────────────────────────────────────────────────────────────

function BlockNode({ block, column, index, depth }: { block: Block; column: Column; index: number; depth: number }) {
    const { doc } = useBuilder();
    const locked = isLocked(doc, block.id);
    const { context, renderOptions, readOnly } = useBuilderEnv();
    const { renaming } = useTree();
    const target = useDropTarget();
    const active = useActiveDrag();
    const { listeners, setNodeRef: setDragRef } = useDraggable({
        id: `layer-block:${block.id}`,
        data: { source: 'canvas-block', blockId: block.id, blockType: block.type } satisfies DragSource,
        disabled: readOnly || renaming === block.id || locked,
    });
    const { setNodeRef: setDropRef } = useDroppable({ id: `layer-drop-block:${block.id}`, data: { target: 'block', blockId: block.id, columnId: column.id, blockType: block.type } satisfies DropZone });
    const showLine = target?.kind === 'block' && target.columnId === column.id && target.index === index;
    // Only a block that hides when empty is rendered here, to tell whether this record leaves it empty.
    const emptyNow = useMemo(() => Boolean(block.hideIfEmpty) && renderBlockContent(block, context, doc.theme, renderOptions).empty, [block, context, doc.theme, renderOptions]);
    const Icon = BLOCK_ICONS[block.type];
    const inner = block.type === 'columns' ? block.props.columns : null;
    const kind = block.name ? BLOCK_LABELS[block.type] : undefined;

    return (
        <Box role={inner ? 'group' : undefined}>
            <Box ref={setDropRef}>
                {showLine && <InsertLine depth={depth} />}
                <Row
                    depth={depth}
                    label={blockName(block)}
                    detail={inner && inner.length > 1 ? [kind, `${inner.length} columns`].filter(Boolean).join(' · ') : kind}
                    icon={<Icon />}
                    selection={{ kind: 'block', id: block.id }}
                    openKey={inner ? block.id : undefined}
                    name={block.name ?? ''}
                    canDuplicate
                    drag={{ setNodeRef: setDragRef, listeners, dragging: active?.source === 'canvas-block' && active.blockId === block.id }}
                    frozen={locked}
                    marks={
                        <>
                            <PartMarks part={block} />
                            <RuleMark rule={block.showWhen} />
                            {block.hideIfEmpty && (
                                <Tooltip title={emptyNow ? "Empty for this record, so it's hidden in the PDF" : 'Hidden in the PDF when it is empty'} arrow>
                                    <VisibilityOffOutlinedIcon aria-label="Hides when empty" sx={{ fontSize: 14, mx: 0.5, flexShrink: 0, color: emptyNow ? 'var(--mui-palette-warning-main)' : 'var(--mui-palette-text-muted)' }} />
                                </Tooltip>
                            )}
                        </>
                    }
                />
            </Box>
            {inner && <ColumnNodes columns={inner} ownerId={block.id} depth={depth + 1} />}
        </Box>
    );
}

/** Marks a locked (CRM-430) or synced (CRM-431) section or block. */
function PartMarks({ part }: { part: Section | Block }) {
    return (
        <>
            {part.locked && (
                <Tooltip title="Locked: unlock it to change it" arrow>
                    <LockOutlinedIcon aria-label="Locked" sx={{ fontSize: 14, mx: 0.5, flexShrink: 0, color: 'var(--mui-palette-text-secondary)' }} />
                </Tooltip>
            )}
            {part.synced && (
                <Tooltip title="Synced with the library" arrow>
                    <SyncRoundedIcon aria-label="Synced" sx={{ fontSize: 14, mx: 0.5, flexShrink: 0, color: 'var(--crm-text-blue-600)' }} />
                </Tooltip>
            )}
        </>
    );
}

/** Marks a section or block that prints only for some records (its show / hide rule, in words on hover). */
function RuleMark({ rule }: { rule: ShowRule | undefined }) {
    const fields = useShowRuleFields();
    if (!hasShowRule(rule)) return null;
    return (
        <Tooltip title={describeShowRule(rule, fields)} arrow>
            <RuleRoundedIcon aria-label="Has a show / hide rule" sx={{ fontSize: 14, mx: 0.5, flexShrink: 0, color: 'var(--crm-text-blue-600)' }} />
        </Tooltip>
    );
}

/** The blocks of a column, with the line where a dragged block would land. */
function BlockList({ column, depth }: { column: Column; depth: number }) {
    const target = useDropTarget();
    const endLine = target?.kind === 'block' && target.columnId === column.id && target.index === column.blocks.length;
    return (
        <>
            {column.blocks.map((block, i) => (
                <BlockNode key={block.id} block={block} column={column} index={i} depth={depth} />
            ))}
            {column.blocks.length === 0 && <EmptyRow depth={depth} text="No blocks" />}
            {endLine && <InsertLine depth={depth} />}
        </>
    );
}

// ─── Columns ────────────────────────────────────────────────────────────────────

/** A column of a section or Columns block (`ownerId`) with several: dragged along its own row of columns. */
function ColumnNode({ column, index, count, ownerId, depth }: { column: Column; index: number; count: number; ownerId: string; depth: number }) {
    const { doc } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const locked = isLocked(doc, ownerId);
    const { collapsed } = useTree();
    const target = useDropTarget();
    const active = useActiveDrag();
    const { setNodeRef, isOver } = useDroppable({ id: `layer-drop-column:${column.id}`, data: { target: 'column', columnId: column.id, ownerId, stacked: true } satisfies DropZone });
    const { listeners, setNodeRef: setDragRef } = useDraggable({
        id: `layer-column:${column.id}`,
        data: { source: 'canvas-column', columnId: column.id, ownerId, label: `Column ${index + 1}` } satisfies DragSource,
        disabled: readOnly || locked,
    });
    const open = !collapsed.has(column.id);
    const columnDrag = active?.source === 'canvas-column';
    const lineAt = target?.kind === 'column' && target.ownerId === ownerId ? target.index : -1;
    return (
        <Box ref={setNodeRef} role="group">
            {lineAt === index && <InsertLine depth={depth} />}
            <Row
                depth={depth}
                label={`Column ${index + 1}`}
                detail={`${Math.round(column.widthPct)}%`}
                icon={<CropPortraitOutlinedIcon />}
                selection={{ kind: 'column', id: column.id }}
                openKey={column.id}
                drag={{ setNodeRef: setDragRef, listeners, dragging: columnDrag && active.columnId === column.id }}
                frozen={locked}
                dropHere={isOver && Boolean(active) && !columnDrag && !open}
            />
            {open && <BlockList column={column} depth={depth + 1} />}
            {lineAt === count && index === count - 1 && <InsertLine depth={depth} />}
        </Box>
    );
}

/** The only column of a section or Columns block: its blocks are listed directly, and the whole list takes dropped blocks. */
function OnlyColumn({ column, ownerId, depth }: { column: Column; ownerId: string; depth: number }) {
    const { setNodeRef } = useDroppable({ id: `layer-drop-only-column:${ownerId}`, data: { target: 'column', columnId: column.id, ownerId, stacked: true } satisfies DropZone });
    return (
        <Box ref={setNodeRef}>
            <BlockList column={column} depth={depth} />
        </Box>
    );
}

/** What is listed under an open section or Columns block (`ownerId`): its columns, or with one column that column's blocks. */
function ColumnNodes({ columns, ownerId, depth }: { columns: readonly Column[]; ownerId: string; depth: number }) {
    const { collapsed } = useTree();
    if (collapsed.has(ownerId)) return null;
    if (columns.length === 1) return <OnlyColumn column={columns[0]} ownerId={ownerId} depth={depth} />;
    return columns.map((column, i) => <ColumnNode key={column.id} column={column} index={i} count={columns.length} ownerId={ownerId} depth={depth} />);
}

// ─── Sections ───────────────────────────────────────────────────────────────────

function SectionNode({ section, band, index }: { section: Section; band: Band; index: number }) {
    const { readOnly } = useBuilderEnv();
    const { collapsed, renaming } = useTree();
    const target = useDropTarget();
    const active = useActiveDrag();
    const single = section.columns.length === 1;
    const { listeners, setNodeRef: setDragRef } = useDraggable({
        id: `layer-section:${section.id}`,
        data: { source: 'canvas-section', sectionId: section.id, label: sectionName(section, index) } satisfies DragSource,
        disabled: readOnly || renaming === section.id || Boolean(section.locked),
    });
    const { setNodeRef: setSectionDrop } = useDroppable({ id: `layer-drop-section:${section.id}`, data: { target: 'section', sectionId: section.id, band } satisfies DropZone });
    // With one column its blocks are listed directly under the section, so the whole section takes dropped blocks.
    const { setNodeRef: setColumnDrop, isOver: overColumn } = useDroppable({ id: `layer-drop-only-column:${section.id}`, data: { target: 'column', columnId: section.columns[0].id, ownerId: section.id, stacked: true } satisfies DropZone, disabled: !single });
    const dropRef = useMergedRef(setSectionDrop, setColumnDrop);
    const open = !collapsed.has(section.id);
    const showLine = (target?.kind === 'section' || target?.kind === 'newSection') && target.band === band && target.index === index;

    return (
        <Box ref={dropRef} role="group">
            {showLine && <InsertLine depth={1} />}
            <Row
                depth={1}
                label={sectionName(section, index)}
                detail={single ? undefined : `${section.columns.length} columns`}
                icon={<ViewWeekOutlinedIcon />}
                selection={{ kind: 'section', id: section.id }}
                openKey={section.id}
                name={section.name ?? ''}
                canDuplicate
                drag={{ setNodeRef: setDragRef, listeners, dragging: active?.source === 'canvas-section' && active.sectionId === section.id }}
                frozen={Boolean(section.locked)}
                marks={
                    <>
                        <PartMarks part={section} />
                        <RuleMark rule={section.showWhen} />
                    </>
                }
                dropHere={single && overColumn && Boolean(active) && !open}
            />
            {open && (single ? <BlockList column={section.columns[0]} depth={2} /> : section.columns.map((column, i) => <ColumnNode key={column.id} column={column} index={i} count={section.columns.length} ownerId={section.id} depth={2} />))}
        </Box>
    );
}

// ─── Bands ──────────────────────────────────────────────────────────────────────

function BandNode({ band }: { band: Band }) {
    const { doc } = useBuilder();
    const { collapsed } = useTree();
    const target = useDropTarget();
    const active = useActiveDrag();
    const { setNodeRef, isOver } = useDroppable({ id: `layer-drop-band:${band}`, data: { target: 'band', band } satisfies DropZone });
    const sections = doc[band];
    const open = !collapsed.has(bandKey(band));
    const endLine = (target?.kind === 'section' || target?.kind === 'newSection') && target.band === band && target.index === sections.length;
    const pages = band === 'body' ? undefined : band === 'header' && doc.page.headerOn === 'firstPage' ? 'first page only' : 'every page';

    return (
        <Box ref={setNodeRef} role="group" sx={{ pb: 0.5 }}>
            <Row depth={0} label={BAND_LABELS[band]} detail={pages} icon={<WebAssetOutlinedIcon />} openKey={bandKey(band)} dropHere={isOver && Boolean(active) && (!open || sections.length === 0)} />
            {open && sections.map((section, i) => <SectionNode key={section.id} section={section} band={band} index={i} />)}
            {open && sections.length === 0 && <EmptyRow depth={1} text="No sections" />}
            {open && endLine && sections.length > 0 && <InsertLine depth={1} />}
        </Box>
    );
}

// ─── Tab ────────────────────────────────────────────────────────────────────────

/** The rows above an item that must be open for it to show. */
function ancestorKeys(doc: ReturnType<typeof useBuilder>['doc'], selection: Selection): string[] {
    if (selection.kind === 'section') {
        const band = BANDS.find((b) => doc[b].some((s) => s.id === selection.id));
        return band ? [bandKey(band)] : [];
    }
    const at = selection.kind === 'column' ? findColumn(doc, selection.id) : findBlock(doc, selection.id);
    if (!at) return [];
    // Each Columns block it is inside, after the column that block sits in.
    const around = at.ancestors.flatMap((block) => [findBlock(doc, block.id)?.column.id ?? '', block.id]);
    return [bandKey(at.band), at.section.id, ...around, ...(selection.kind === 'block' ? [at.column.id] : [])];
}

/** The keys of every row under these columns that can be closed: the columns, and the Columns blocks in them with theirs. */
const closableKeys = (columns: readonly Column[]): string[] =>
    columns.flatMap((column) => [column.id, ...column.blocks.flatMap((block) => (block.type === 'columns' ? [block.id, ...closableKeys(block.props.columns)] : []))]);

export function LayersTab() {
    const { doc, selection } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
    const [renaming, setRenaming] = useState<string | null>(null);
    const treeRef = useRef<HTMLDivElement>(null);

    const toggle = useCallback((key: string) => {
        // A row that closes under the pointer gets no mouse-leave, so its outline on the page is cleared here.
        markOnCanvas(null);
        setCollapsed((prev) => {
            const next = new Set(prev);
            if (!next.delete(key)) next.add(key);
            return next;
        });
    }, []);
    const tree = useMemo<TreeApi>(() => ({ collapsed, toggle, renaming, setRenaming }), [collapsed, toggle, renaming]);

    // Selecting an item (on the page too) opens the rows above it. Keyed on the selection alone, so a row above the
    // selected item can still be collapsed afterwards.
    const docRef = useRef(doc);
    useEffect(() => {
        docRef.current = doc;
    });
    useEffect(() => {
        if (!selection) return;
        const keys = ancestorKeys(docRef.current, selection);
        setCollapsed((prev) => (keys.some((key) => prev.has(key)) ? new Set([...prev].filter((key) => !keys.includes(key))) : prev));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the selection's kind and id say when it changed
    }, [selection?.kind, selection?.id]);

    useEffect(() => () => markOnCanvas(null), []);

    const collapseAll = () => setCollapsed(new Set(BANDS.flatMap((band) => doc[band].flatMap((section) => [section.id, ...closableKeys(section.columns)]))));

    /** Arrow keys walk the rows, → / ← open and close, Enter selects, F2 renames. */
    const onKeyDown = (e: React.KeyboardEvent) => {
        if (isTyping(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
        const row = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
        if (!row || !treeRef.current) return;
        const rows = [...treeRef.current.querySelectorAll<HTMLElement>('[role="treeitem"]')];
        const i = rows.indexOf(row);
        const expanded = row.getAttribute('aria-expanded');
        const openKey = row.dataset.openKey;
        if (e.key === 'ArrowDown') rows[i + 1]?.focus();
        else if (e.key === 'ArrowUp') rows[i - 1]?.focus();
        else if (e.key === 'Home') rows[0]?.focus();
        else if (e.key === 'End') rows[rows.length - 1]?.focus();
        else if (e.key === 'ArrowRight') {
            if (expanded === 'false' && openKey) toggle(openKey);
            else rows[i + 1]?.focus();
        } else if (e.key === 'ArrowLeft') {
            if (expanded === 'true' && openKey) toggle(openKey);
            else {
                const level = Number(row.getAttribute('aria-level'));
                rows
                    .slice(0, i)
                    .reverse()
                    .find((r) => Number(r.getAttribute('aria-level')) < level)
                    ?.focus();
            }
        } else if (e.key === 'Enter' || e.key === ' ') row.click();
        else if (e.key === 'F2' && row.dataset.renameId) setRenaming(row.dataset.renameId);
        else return;
        e.preventDefault();
    };

    const toolBtn = { width: 28, height: 28, borderRadius: '7px', color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } } as const;

    return (
        <TreeContext.Provider value={tree}>
            <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pl: 2, pr: 1, py: 0.75, borderBottom: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                    <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.74rem', color: 'var(--crm-slate-600)' }}>
                        {readOnly ? 'Click a row to find it on the page.' : 'Click a row to select it on the page (Shift or Ctrl + click for several). Drag rows to move them (or Alt + arrow keys); double-click to rename.'}
                    </Typography>
                    <Tooltip title="Expand all" arrow>
                        <IconButton size="small" aria-label="Expand all" onClick={() => setCollapsed(new Set())} sx={toolBtn}>
                            <UnfoldMoreRoundedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Collapse all sections" arrow>
                        <IconButton size="small" aria-label="Collapse all sections" onClick={collapseAll} sx={toolBtn}>
                            <UnfoldLessRoundedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                    </Tooltip>
                </Box>
                <Box ref={treeRef} role="tree" aria-label="Layers" onKeyDown={onKeyDown} sx={{ position: 'relative', flex: 1, minHeight: 0, overflowY: 'auto', py: 1 }}>
                    {BANDS.map((band) => (
                        <BandNode key={band} band={band} />
                    ))}
                </Box>
            </Box>
        </TreeContext.Provider>
    );
}
