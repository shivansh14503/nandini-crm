'use client';

import React, { useState } from 'react';
import { Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Typography, useMediaQuery, useTheme } from '@mui/material';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import type { DuplicateGroupMember } from '@/types/duplicates.types';
import { fmtInstantDay } from '@/utils/formats';
import { outlinedActionSx } from './duplicateFinderUi';
import { hintSx } from './mergeUi';

/**
 * A group of more than two records: which two to compare and merge first (DAT-02 merges a pair at a time; a group of
 * three takes two merges, each undoable on its own). The two oldest are ticked to start with.
 */
export function PickMergePairDialog({
    members,
    showNumber,
    onClose,
    onPick,
}: {
    members: DuplicateGroupMember[];
    showNumber: boolean;
    onClose: () => void;
    onPick: (ids: [string, string]) => void;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const visible = members.filter((m): m is DuplicateGroupMember & { id: string } => m.visible && Boolean(m.id));
    const [picked, setPicked] = useState<string[]>(visible.slice(0, 2).map((m) => m.id));

    const toggle = (id: string) =>
        setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 2 ? [prev[1], id] : [...prev, id]));

    return (
        <Dialog
            open
            onClose={onClose}
            fullScreen={phone}
            maxWidth="sm"
            fullWidth
            aria-labelledby="merge-pair-title"
            slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px', backgroundColor: 'var(--mui-palette-background-paper)', backgroundImage: 'none' } } }}
        >
            <DialogTitle id="merge-pair-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', pb: 0.5 }}>
                Which two records?
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Typography sx={hintSx}>Records are merged two at a time. Pick two to compare; merge the others afterwards.</Typography>
                <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                    {visible.map((m) => {
                        const name = m.name || 'Untitled';
                        const title = showNumber && m.code ? `${m.code} · ${name}` : name;
                        const meta = [m.organizationName, m.ownerName, m.createdAt ? `created ${fmtInstantDay(m.createdAt)}` : null, m.status].filter(Boolean).join(' · ');
                        return (
                            <FormControlLabel
                                key={m.id}
                                sx={{ m: 0, py: 0.5, alignItems: 'flex-start', borderBottom: '1px solid var(--mui-palette-border-light)' }}
                                control={<Checkbox size="small" checked={picked.includes(m.id)} onChange={() => toggle(m.id)} />}
                                label={
                                    <Box sx={{ pt: 1, minWidth: 0 }}>
                                        <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{title}</Typography>
                                        {meta && <Typography sx={{ ...hintSx, fontSize: '0.74rem', overflowWrap: 'anywhere' }}>{meta}</Typography>}
                                    </Box>
                                }
                            />
                        );
                    })}
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} sx={outlinedActionSx}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    disabled={picked.length !== 2}
                    onClick={() => {
                        // Keep the group's order (oldest first): the first is the default record to keep.
                        const ordered = visible.filter((m) => picked.includes(m.id)).map((m) => m.id);
                        onPick([ordered[0], ordered[1]]);
                    }}
                    sx={{ ...primaryButtonSx, minHeight: 40 }}
                >
                    Compare {picked.length === 2 ? 'these two' : ''}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
