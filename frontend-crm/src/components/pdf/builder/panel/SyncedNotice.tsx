'use client';

import React from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import SyncRoundedIcon from '@mui/icons-material/SyncRounded';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { usePdfSavedItems, useSyncPdfSavedItem } from '@/hooks/queries/usePdfTemplates';
import { itemContentOf, sameAsItem, syncedCopy, withPaletteColors, type Block, type Section } from '@/lib/pdf-document';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { findBlock, findSection } from '../state/docOps';

/** How a synced copy stands against its library item (CRM-431). */
type SyncState = 'same' | 'changed' | 'behind' | 'missing';

const STATE_TEXT: Record<SyncState, string> = {
    same: 'Same as the library.',
    changed: 'Changed here. Other templates keep the library version until you update everywhere.',
    behind: 'The library has a newer version. Get latest brings it here (your changes to this copy are replaced).',
    missing: 'Its library item was deleted. Detach it to keep it as a plain copy.',
};

/**
 * Above the settings of a synced section or block (CRM-431): which library item it is linked to, whether it differs,
 * and Update everywhere / Get latest / Detach.
 */
export function SyncedNotice({ kind, id }: { kind: 'section' | 'block'; id: string }) {
    const { doc, edit } = useBuilder();
    const { module, templateId, readOnly, notify } = useBuilderEnv();
    const saved = usePdfSavedItems(module);
    const sync = useSyncPdfSavedItem(module);
    const part: Section | Block | undefined = kind === 'section' ? findSection(doc, id)?.section : findBlock(doc, id)?.block;
    const link = part?.synced;
    if (!part || !link) return null;
    const item = saved.data?.find((i) => i.id === link.itemId);
    // The library holds plain colours (as Save to library stores them): brand colours of this template are compared and sent as such.
    const asPrinted = withPaletteColors(part, doc.theme.palette);
    const state: SyncState | null = saved.isLoading ? null : !item ? 'missing' : link.revision < item.revision ? 'behind' : sameAsItem(asPrinted, item.content) ? 'same' : 'changed';

    /** The part in the document being edited (immer draft), with a way to put another in its place. */
    const at = (d: typeof doc) => {
        if (kind === 'section') {
            const where = findSection(d, id);
            return where ? { part: where.section as Section | Block, put: (next: Section | Block) => void (d[where.band][where.index] = next as Section) } : null;
        }
        const where = findBlock(d, id);
        return where ? { part: where.block as Section | Block, put: (next: Section | Block) => void (where.column.blocks[where.blockIndex] = next as Block) } : null;
    };

    const detach = () =>
        edit((d) => {
            const found = at(d);
            if (found) delete found.part.synced;
        });
    const getLatest = () => {
        if (!item) return;
        edit((d) => {
            const found = at(d);
            if (found) found.put(syncedCopy(item.content, found.part, { itemId: item.id, revision: item.revision }));
        });
    };
    const updateEverywhere = () => {
        if (!item) return;
        sync.mutate(
            { id: item.id, revision: link.revision, content: itemContentOf(asPrinted, kind), templateId },
            {
                onSuccess: ({ item: updated, templates }) => {
                    edit((d) => {
                        const found = at(d);
                        if (found?.part.synced) found.part.synced.revision = updated.revision;
                    });
                    const others = templates.length ? ` and in ${templates.length} other template${templates.length === 1 ? '' : 's'} (${templates.map((t) => t.name).join(', ')})` : '';
                    notify(`Updated "${updated.name}" in the library${others}. Save this template to keep its copy.`);
                },
                onError: (err) => notify(errorMessage(err, 'Could not update the library item.'), 'error'),
            },
        );
    };

    return (
        <Box sx={{ mx: 2, mt: 1.5, px: 1.25, py: 1, borderRadius: '8px', border: '1px solid var(--mui-palette-primary-softBorder)', backgroundColor: 'var(--mui-palette-primary-soft)' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <SyncRoundedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-700)' }} />
                <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-text-blue-900)' }} noWrap title={item?.name}>
                    Synced{item ? `: ${item.name}` : ''}
                </Typography>
                {saved.isLoading && <CircularProgress size={14} />}
            </Box>
            {state && <Typography sx={{ mt: 0.5, fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>{STATE_TEXT[state]}</Typography>}
            {state && !readOnly && (
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1 }}>
                    {state === 'changed' && (
                        <Button size="small" variant="contained" disabled={sync.isPending} onClick={updateEverywhere} startIcon={sync.isPending ? <CircularProgress size={12} sx={{ color: 'inherit' }} /> : undefined} sx={primaryButtonSx}>
                            Update everywhere
                        </Button>
                    )}
                    {(state === 'behind' || state === 'changed') && (
                        <Button size="small" variant="outlined" onClick={getLatest} sx={secondaryButtonSx}>
                            {state === 'behind' ? 'Get latest' : 'Undo my changes'}
                        </Button>
                    )}
                    <Button size="small" variant="outlined" onClick={detach} sx={secondaryButtonSx}>
                        Detach
                    </Button>
                </Box>
            )}
        </Box>
    );
}
