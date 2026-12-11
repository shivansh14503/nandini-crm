'use client';

import React from 'react';
import { Box, IconButton, Tooltip } from '@mui/material';
import OpenWithRoundedIcon from '@mui/icons-material/OpenWithRounded';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import BookmarkAddOutlinedIcon from '@mui/icons-material/BookmarkAddOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import CropFreeRoundedIcon from '@mui/icons-material/CropFreeRounded';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { DRAG_GRIP_ATTR } from '../dnd/BuilderDnd';
import { useSelectionActions } from '../state/useSelectionActions';

/** Floating action bar shown on the selected section / column / block (drag, select what it sits in, duplicate, save to library, lock, delete). */

interface Props {
    label: string;
    /** Drag handle wiring from useDraggable (the handle is shown when listeners are given). */
    handleRef?: (node: HTMLElement | null) => void;
    handleListeners?: object;
    handleAttributes?: object;
    /** Selects the column, section or Columns block around it, named by `parentLabel` ("Select column"). */
    onSelectParent?: () => void;
    parentLabel?: string;
    onDuplicate?: () => void;
    onSave?: () => void;
    /** Lock / unlock (CRM-430); `locked` says which it does. */
    onToggleLock?: () => void;
    locked?: boolean;
    onDelete?: () => void;
    placement?: 'top' | 'bottom';
}

const btnSx = { width: 26, height: 26, borderRadius: '6px', color: '#1e40af', '&:hover': { backgroundColor: '#dbeafe' } } as const;

function Action({ title, onClick, children, danger }: { title: string; onClick?: () => void; children: React.ReactNode; danger?: boolean }) {
    if (!onClick) return null;
    return (
        <Tooltip title={title} arrow>
            <IconButton
                size="small"
                aria-label={title}
                onClick={(e) => {
                    e.stopPropagation();
                    onClick();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                sx={danger ? { ...btnSx, color: '#dc2626', '&:hover': { backgroundColor: '#fee2e2' } } : btnSx}
            >
                {children}
            </IconButton>
        </Tooltip>
    );
}

export function ElementToolbar({ label, handleRef, handleListeners, handleAttributes, onSelectParent, parentLabel = 'Select what it sits in', onDuplicate, onSave, onToggleLock, locked, onDelete, placement = 'top' }: Props) {
    return (
        <Box
            role="toolbar"
            aria-label={`${label} actions`}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            sx={{
                position: 'absolute',
                right: 0,
                ...(placement === 'top' ? { top: 0, transform: 'translateY(calc(-100% - 4px))' } : { bottom: 0, transform: 'translateY(calc(100% + 4px))' }),
                zIndex: 20,
                display: 'flex',
                alignItems: 'center',
                gap: 0.25,
                p: 0.25,
                borderRadius: '8px',
                backgroundColor: '#fff',
                border: '1px solid #bfdbfe',
                boxShadow: '0 4px 12px rgba(15,23,42,0.12)',
                fontFamily: 'inherit',
            }}
        >
            {handleListeners && (
                <Tooltip title="Drag to move (or Alt + arrow keys)" arrow>
                    <Box
                        ref={handleRef}
                        {...handleAttributes}
                        {...handleListeners}
                        {...{ [DRAG_GRIP_ATTR]: '' }}
                        aria-label={`Drag ${label}`}
                        sx={{ ...btnSx, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'grab', touchAction: 'none' }}
                    >
                        <OpenWithRoundedIcon sx={{ fontSize: 16 }} />
                    </Box>
                </Tooltip>
            )}
            <Action title={parentLabel} onClick={onSelectParent}>
                <CropFreeRoundedIcon sx={{ fontSize: 16 }} />
            </Action>
            <Action title="Duplicate" onClick={onDuplicate}>
                <ContentCopyOutlinedIcon sx={{ fontSize: 15 }} />
            </Action>
            <Action title="Save to library" onClick={onSave}>
                <BookmarkAddOutlinedIcon sx={{ fontSize: 16 }} />
            </Action>
            <Action title={locked ? 'Unlock' : 'Lock: no changes until unlocked'} onClick={onToggleLock}>
                {locked ? <LockOpenOutlinedIcon sx={{ fontSize: 16 }} /> : <LockOutlinedIcon sx={{ fontSize: 15 }} />}
            </Action>
            <Action title="Delete" onClick={onDelete} danger>
                <DeleteOutlineRoundedIcon sx={{ fontSize: 16 }} />
            </Action>
        </Box>
    );
}

/**
 * The toolbar of the selected section or block. With several selected (CRM-411) it stands for all of them: the handle
 * drags them together, Duplicate, Lock and Delete act on each, and the actions for one item alone are left out.
 * Locked (CRM-430): no handle and no Delete; inside something locked, only selecting and saving to the library.
 */
export function SelectionToolbar({ label, onSelectParent, onSave, handleListeners, ...rest }: Omit<Props, 'onDuplicate' | 'onDelete' | 'onToggleLock' | 'locked'>) {
    const actions = useSelectionActions();
    const several = actions.count > 1;
    const free = actions.lock === null;
    return (
        <ElementToolbar
            {...rest}
            label={several ? actions.label : label}
            handleListeners={free ? handleListeners : undefined}
            onSelectParent={several ? undefined : onSelectParent}
            onSave={several ? undefined : onSave}
            onDuplicate={actions.lock === 'inherited' ? undefined : actions.duplicate}
            onToggleLock={actions.lock === 'inherited' ? undefined : actions.toggleLock}
            locked={actions.lock === 'own'}
            onDelete={free ? actions.remove : undefined}
        />
    );
}

/** Small tab naming the hovered / selected element. */
export function ElementTag({ label, selected }: { label: string; selected: boolean }) {
    return (
        <Box
            sx={{
                position: 'absolute',
                left: -1,
                top: 0,
                transform: 'translateY(-100%)',
                zIndex: 19,
                px: 0.75,
                py: '1px',
                borderRadius: '4px 4px 0 0',
                fontSize: '10px',
                fontWeight: 700,
                lineHeight: 1.5,
                letterSpacing: 0.2,
                whiteSpace: 'nowrap',
                color: '#fff',
                backgroundColor: selected ? '#2563eb' : '#60a5fa',
                pointerEvents: 'none',
                fontFamily: 'Inter, "Segoe UI", Arial, sans-serif',
            }}
        >
            {label}
        </Box>
    );
}
