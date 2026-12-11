'use client';

import React, { useRef, useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Switch, TextField, Typography } from '@mui/material';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useSavePdfItem } from '@/hooks/queries/usePdfTemplates';
import type { SavedItemContent } from '@/lib/pdf-document';
import { PDF_MODULE_LABELS } from '@/types/pdfTemplate.types';
import { useBuilder, useBuilderEnv } from './state/builderState';
import { findBlock, findSection } from './state/docOps';

/** What "Save to library" was asked for: the section / block (as on the page) and the name to suggest. */
export interface LibraryRequest {
    content: SavedItemContent;
    name: string;
}

/**
 * "Save to library". A synced item (CRM-431) stays linked to its copies, starting with the part it was saved from:
 * that part becomes its first copy.
 */
export function LibraryDialog({ request, onClose }: { request: LibraryRequest | null; onClose: () => void }) {
    const { edit } = useBuilder();
    const { module, notify } = useBuilderEnv();
    const saveItem = useSavePdfItem(module);
    const nameRef = useRef<HTMLInputElement | null>(null);
    const [name, setName] = useState('');
    const [synced, setSynced] = useState(false);
    const [shownFor, setShownFor] = useState<LibraryRequest | null>(null);
    // A new request starts from its suggested name, not synced.
    if (request !== shownFor) {
        setShownFor(request);
        if (request) {
            setName(request.name);
            setSynced(false);
        }
    }
    const moduleLabel = PDF_MODULE_LABELS[module].toLowerCase();

    const save = () => {
        if (!request) return;
        const { content } = request;
        saveItem.mutate(
            { name: name.trim(), content, synced },
            {
                onSuccess: (item) => {
                    onClose();
                    if (!synced) return notify('Saved to the library');
                    const sourceId = content.kind === 'section' ? content.section.id : content.block.id;
                    edit((d) => {
                        const part = content.kind === 'section' ? findSection(d, sourceId)?.section : findBlock(d, sourceId)?.block;
                        if (part) part.synced = { itemId: item.id, revision: item.revision };
                    });
                    notify('Saved to the library as a synced item: this part is now its first copy');
                },
                onError: (err) => notify(errorMessage(err, 'Could not save to the library.'), 'error'),
            },
        );
    };

    return (
        <Dialog
            open={Boolean(request)}
            onClose={onClose}
            maxWidth="xs"
            fullWidth
            // Focus (and select) the name once the open animation is done; autoFocus fires while it is still hidden.
            slotProps={{ paper: { sx: { borderRadius: '12px' } }, transition: { onEntered: () => nameRef.current?.select() } }}
        >
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>Save to library</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-600)' }}>Saved items appear in Contents → Saved for every {moduleLabel} template.</Typography>
                <TextField inputRef={nameRef} size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} />
                <Box component="label" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, cursor: 'pointer' }}>
                    <Switch size="small" checked={synced} onChange={(e) => setSynced(e.target.checked)} slotProps={{ input: { 'aria-label': 'Synced' } }} sx={{ mt: '-2px' }} />
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>Synced</Typography>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                            {synced
                                ? 'Copies stay linked: change one, then Update everywhere to change it in every template that uses it.'
                                : 'Off: inserting it places a plain copy that never changes with the library.'}
                        </Typography>
                    </Box>
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" disabled={!name.trim() || saveItem.isPending} onClick={save} sx={primaryButtonSx}>
                    Save
                </Button>
            </DialogActions>
        </Dialog>
    );
}
