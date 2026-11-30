'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Avatar, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useFormContext, useWatch } from 'react-hook-form';
import type { LineItem, LineItemsValues } from '@/types/lineItem.types';
import { useFormMode } from '@/context/FormModeContext';
import { LINE_ITEM_CATEGORY_FIELD, lineItemsWithTotals, linesOfCategories, removedCategories, sameCategory, useLineProducts } from './lineItemCategories';

type GuardedFormValues = LineItemsValues & { productCategory?: string[] };

interface PendingRemoval {
    next: string[];
    categories: string[];
    lines: LineItem[];
}

/**
 * The Product Category field of a record whose line items follow it (CRM-173): removing a category that still has
 * line items asks first; on confirm the category and its lines go together (with the totals recomputed), on cancel
 * nothing changes. Pass `onBeforeChange` to the field and render `dialog`.
 */
export function useProductCategoryLineGuard(): { onBeforeChange: (next: string[], previous: string[]) => boolean; dialog: React.ReactNode } {
    const { control, setValue, getValues, formState } = useFormContext<GuardedFormValues>();
    const watched = useWatch({ control, name: 'lineItems' });
    const lines = useMemo(() => (Array.isArray(watched) ? watched : []), [watched]);
    // Nothing can be removed on a view page: no lookup there.
    const editable = useFormMode().mode !== 'view';
    const { products } = useLineProducts(lines, editable);
    const categoryById = useMemo(() => new Map(products.map((p) => [p.id, p.productCategory])), [products]);
    const [pending, setPending] = useState<PendingRemoval | null>(null);

    const onBeforeChange = useCallback(
        (next: string[], previous: string[]) => {
            const removed = removedCategories(previous, next);
            if (removed.length === 0) return true;
            const affected = linesOfCategories(lines, removed, (id) => categoryById.get(id));
            if (affected.length === 0) return true;
            const categories = removed.filter((c) => affected.some((line) => sameCategory(categoryById.get(line.productId), c)));
            setPending({ next, categories, lines: affected });
            return false;
        },
        [lines, categoryById]
    );

    const options = { shouldDirty: true, shouldValidate: formState.isSubmitted };
    const confirm = () => {
        if (!pending) return;
        const drop = new Set(pending.lines.map((line) => line.id));
        const values = getValues();
        const kept = (Array.isArray(values.lineItems) ? values.lineItems : []).filter((line) => !drop.has(line.id));
        const written = lineItemsWithTotals(kept, { lumpSumDiscount: values.lumpSumDiscount, roundOff: values.roundOff, gstType: values.gstType });
        for (const [key, value] of Object.entries(written)) setValue(key as keyof LineItemsValues, value as never, options);
        setValue(LINE_ITEM_CATEGORY_FIELD, pending.next, options);
        setPending(null);
    };

    const count = pending?.lines.length ?? 0;
    const names = pending?.categories.join(', ') ?? '';
    const dialog = (
        <Dialog
            open={pending !== null}
            onClose={() => setPending(null)}
            maxWidth="xs"
            fullWidth
            slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}
            aria-labelledby="category-lines-title"
            aria-describedby="category-lines-description"
        >
            <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, pb: 1 }}>
                <Avatar sx={{ bgcolor: 'var(--mui-palette-warning-soft)', color: 'var(--mui-palette-warning-main)', width: 40, height: 40 }}>
                    <WarningAmberRoundedIcon />
                </Avatar>
                <Typography id="category-lines-title" sx={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--crm-slate-900)', minWidth: 0, overflowWrap: 'anywhere' }}>
                    Remove {names}?
                </Typography>
            </DialogTitle>
            <DialogContent>
                <Typography id="category-lines-description" sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.6 }}>
                    {count === 1 ? '1 line item is' : `${count} line items are`} of {names}. Removing the category removes{' '}
                    {count === 1 ? 'that line item' : 'those line items'} too:
                </Typography>
                <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5, fontSize: '0.85rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                    {pending?.lines.map((line) => <li key={line.id}>{line.productName || 'Unnamed product'}</li>)}
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2.5, gap: 1, flexWrap: 'wrap' }}>
                <Button
                    autoFocus
                    variant="outlined"
                    onClick={() => setPending(null)}
                    sx={{
                        textTransform: 'none',
                        fontWeight: 600,
                        borderRadius: '8px',
                        border: '1px solid var(--mui-palette-border-main)',
                        color: 'var(--crm-slate-700)',
                        '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                    }}
                >
                    Keep Category
                </Button>
                <Button
                    variant="contained"
                    onClick={confirm}
                    sx={{
                        textTransform: 'none',
                        fontWeight: 700,
                        borderRadius: '8px',
                        boxShadow: 'none',
                        background: 'var(--crm-fill-red-700)',
                        color: '#ffffff',
                        '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
                    }}
                >
                    Remove Category &amp; Lines
                </Button>
            </DialogActions>
        </Dialog>
    );
    return { onBeforeChange, dialog };
}
