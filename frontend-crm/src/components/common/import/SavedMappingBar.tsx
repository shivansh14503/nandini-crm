'use client';

import React, { useState } from 'react';
import { Box, Button, IconButton, ListSubheader, Menu, MenuItem, Typography } from '@mui/material';
import { Select } from '@/components/common/Select';
import { BookmarkAddOutlined, MoreVertRounded } from '@mui/icons-material';
import type { SavedImportMapping } from '@/services/importMappings.service';
import type { AppliedMapping } from './importMapping';

const LABEL_ID = 'import-saved-mapping-label';

interface SavedMappingBarProps {
    mappings: readonly SavedImportMapping[];
    applied: AppliedMapping;
    missingColumns: readonly string[];
    droppedFields: number;
    /** A saved mapping's id, or 'auto' for automatic matching. */
    onPick: (id: string) => void;
    onSave: () => void;
    onRename: (mapping: SavedImportMapping) => void;
    onUpdate: (mapping: SavedImportMapping) => void;
    onDelete: (mapping: SavedImportMapping) => void;
    busy?: boolean;
}

const outlinedBtnSx = {
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.8rem',
    minHeight: 36,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

const iconBtnSx = { ...outlinedBtnSx, width: 36, height: 36, p: 0, color: 'var(--mui-palette-text-secondary)' } as const;

const subheaderSx = { fontSize: '0.7rem', fontWeight: 700, lineHeight: '28px', color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-paper)' } as const;

/**
 * The saved column mappings of the import wizard (DAT-04 PR E), above the column list: which mapping the file has
 * (picked automatically for a file seen before), a saved one to apply instead, "Save mapping…", and the owner's
 * Rename / Update with current columns / Delete.
 */
export function SavedMappingBar(props: SavedMappingBarProps) {
    const { mappings, applied } = props;
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    const mine = mappings.filter((m) => !m.shared);
    const shared = mappings.filter((m) => m.shared);
    const current = applied.kind === 'saved' ? mappings.find((m) => m.id === applied.id) : undefined;
    const value = applied.kind === 'saved' && current ? applied.id : applied.kind === 'recent' ? 'recent' : 'auto';

    const status =
        applied.kind === 'saved'
            ? `Columns mapped with "${applied.name}"${applied.shared ? ' (shared)' : ''}.`
            : applied.kind === 'recent'
              ? `Columns mapped as in your last import of this file layout${applied.fileName ? ` (${applied.fileName})` : ''}.`
              : '';
    const notes = [
        props.missingColumns.length ? `Not in this file: ${props.missingColumns.join(', ')}.` : '',
        props.droppedFields ? `${props.droppedFields} saved ${props.droppedFields === 1 ? 'field is' : 'fields are'} no longer on the form.` : '',
    ].filter(Boolean);

    const act = (fn: (m: SavedImportMapping) => void) => () => {
        setMenuAnchor(null);
        if (current) fn(current);
    };

    return (
        <Box sx={{ mb: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                <Typography id={LABEL_ID} sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)', flex: { xs: '1 1 100%', sm: '0 0 auto' } }}>
                    Column mapping
                </Typography>
                <Select
                    size="small"
                    value={value}
                    clearTo="auto"
                    labelId={LABEL_ID}
                    disabled={props.busy}
                    onChange={(e) => props.onPick(String(e.target.value))}
                    sx={{ flex: { xs: '1 1 0', sm: '0 1 300px' }, minWidth: 0, fontSize: '0.82rem', backgroundColor: 'var(--mui-palette-background-paper)' }}
                >
                    <MenuItem value="auto" sx={{ fontSize: '0.82rem' }}>
                        Automatic matching
                    </MenuItem>
                    {applied.kind === 'recent' && (
                        <MenuItem value="recent" sx={{ fontSize: '0.82rem' }}>
                            As in my last import
                        </MenuItem>
                    )}
                    {mine.length > 0 && <ListSubheader sx={subheaderSx}>MY MAPPINGS</ListSubheader>}
                    {mine.map((m) => (
                        <MenuItem key={m.id} value={m.id} sx={{ fontSize: '0.82rem' }}>
                            {m.name}
                        </MenuItem>
                    ))}
                    {shared.length > 0 && <ListSubheader sx={subheaderSx}>SHARED</ListSubheader>}
                    {shared.map((m) => (
                        <MenuItem key={m.id} value={m.id} sx={{ fontSize: '0.82rem' }}>
                            {m.name}
                        </MenuItem>
                    ))}
                </Select>
                <Button onClick={props.onSave} disabled={props.busy} startIcon={<BookmarkAddOutlined fontSize="small" />} sx={outlinedBtnSx}>
                    Save mapping…
                </Button>
                {current?.canEdit && (
                    <>
                        <IconButton aria-label={`More actions for ${current.name}`} onClick={(e) => setMenuAnchor(e.currentTarget)} disabled={props.busy} sx={iconBtnSx}>
                            <MoreVertRounded fontSize="small" />
                        </IconButton>
                        <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
                            <MenuItem onClick={act(props.onRename)} sx={{ fontSize: '0.82rem' }}>
                                Rename…
                            </MenuItem>
                            <MenuItem onClick={act(props.onUpdate)} sx={{ fontSize: '0.82rem' }}>
                                Update with current columns
                            </MenuItem>
                            <MenuItem onClick={act(props.onDelete)} sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-error-main)' }}>
                                Delete…
                            </MenuItem>
                        </Menu>
                    </>
                )}
            </Box>
            {(status || notes.length > 0) && (
                <Typography sx={{ mt: 0.75, fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                    {[status, ...notes].filter(Boolean).join(' ')}
                    {applied.kind !== 'auto' && (
                        <>
                            {' '}
                            <Box
                                component="button"
                                type="button"
                                onClick={() => props.onPick('auto')}
                                sx={{ p: 0, border: 0, background: 'none', cursor: 'pointer', font: 'inherit', fontWeight: 600, color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' } }}
                            >
                                Use automatic matching
                            </Box>
                        </>
                    )}
                </Typography>
            )}
        </Box>
    );
}
