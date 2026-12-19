'use client';

import React, { useState } from 'react';
import { Autocomplete, Box, Button, IconButton, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useQuery } from '@tanstack/react-query';
import { inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { keyedOption } from '@/components/common/keyedOption';
import { useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import { recordLookupService, type ProductLookupItem } from '@/services/recordLookup.service';
import { MAX_CREATE_PRODUCTS, type CreateRecordProduct } from '@/types/workflow.types';
import { hintSx } from './workflowUi';

/**
 * The products "Create a record" adds to a new opportunity (CRM-645): each a line item at its Product Catalog MRP and
 * Tax Rate, so only Active products that have both can be picked.
 */

/** Why a product can't be priced by a workflow (null: it can). */
export function unpricedReason(product: Pick<ProductLookupItem, 'mrp' | 'taxRate'>): string | null {
    if (!(Number(product.mrp) > 0)) return 'No MRP';
    if (!product.taxRate?.trim()) return 'No Tax Rate';
    return null;
}

function ProductPicker({ value, known, used, onPick }: { value: string; known: ProductLookupItem | undefined; used: ReadonlySet<string>; onPick: (product: ProductLookupItem | null) => void }) {
    const [text, setText] = useState('');
    const [open, setOpen] = useState(false);
    const { items, isFetching } = useLookupSuggestions('product', text, { enabled: open });
    const options = items.filter((p) => p.id === value || !used.has(p.id));
    const selected = known ?? (value ? ({ id: value, productName: 'Loading…' } as ProductLookupItem) : null);
    return (
        <Autocomplete<ProductLookupItem>
            size="small"
            open={open}
            onOpen={() => setOpen(true)}
            onClose={() => setOpen(false)}
            options={options}
            value={selected}
            loading={isFetching}
            filterOptions={(list) => list}
            onInputChange={(_, next, reason) => {
                if (reason === 'input') setText(next);
            }}
            getOptionLabel={(p) => p.productName}
            getOptionDisabled={(p) => unpricedReason(p) !== null}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderOption={(props, p) => {
                const reason = unpricedReason(p);
                return keyedOption(props, p.id, reason ? `${p.productName} (${reason})` : p.productName);
            }}
            onChange={(_, p) => onPick(p)}
            renderInput={(params) => <TextField {...params} label="Product" placeholder="Search the Product Catalog" sx={inputSx} />}
        />
    );
}

export function WorkflowProductsField({ products, onChange }: { products: CreateRecordProduct[]; onChange: (next: CreateRecordProduct[]) => void }) {
    // Names of the products already in the action (a saved rule holds their ids only).
    const ids = products.map((p) => p.productId).filter(Boolean);
    const named = useQuery({
        queryKey: ['workflow-create-products', [...ids].sort()],
        queryFn: ({ signal }) => recordLookupService.products({ ids }, signal),
        enabled: ids.length > 0,
        staleTime: 60 * 1000,
    });
    const [picked, setPicked] = useState<Map<string, ProductLookupItem>>(new Map());
    const byId = new Map([...(named.data ?? []).map((p) => [p.id, p] as const), ...picked]);
    const used = new Set(ids);
    const setRow = (index: number, patch: Partial<CreateRecordProduct>) => onChange(products.map((p, i) => (i === index ? { ...p, ...patch } : p)));

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--mui-palette-text-primary)' }}>Products</Typography>
            {products.map((row, index) => (
                <Box key={index} sx={{ display: 'grid', gap: 1, alignItems: 'start', gridTemplateColumns: 'minmax(0, 1fr) minmax(72px, 110px) auto' }}>
                    <ProductPicker
                        value={row.productId}
                        known={byId.get(row.productId)}
                        used={used}
                        onPick={(product) => {
                            if (product) setPicked((map) => new Map(map).set(product.id, product));
                            setRow(index, { productId: product?.id ?? '' });
                        }}
                    />
                    <TextField
                        size="small"
                        type="number"
                        label="Quantity"
                        value={row.quantity}
                        onChange={(e) => setRow(index, { quantity: e.target.value === '' ? 0 : Number(e.target.value) })}
                        slotProps={{ htmlInput: { min: 1, step: 1 } }}
                        sx={inputSx}
                    />
                    <Tooltip title="Remove product">
                        <IconButton size="small" aria-label="Remove product" onClick={() => onChange(products.filter((_, i) => i !== index))} sx={deleteIconButtonSx}>
                            <CloseRoundedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                </Box>
            ))}
            {products.length < MAX_CREATE_PRODUCTS && (
                <Box>
                    <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => onChange([...products, { productId: '', quantity: 1 }])} sx={secondaryButtonSx}>
                        Add product
                    </Button>
                </Box>
            )}
            <Typography sx={hintSx}>Each product becomes a line item at its Product Catalog MRP and Tax Rate, with its description. Products without an MRP or a Tax Rate can&apos;t be picked.</Typography>
        </Box>
    );
}
