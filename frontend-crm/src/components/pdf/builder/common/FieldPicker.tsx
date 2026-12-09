'use client';

import React, { useRef, useState } from 'react';
import { Autocomplete, Box, Button, Popover, TextField, Typography, type PopperProps, type SxProps, type Theme } from '@mui/material';
import DataObjectOutlinedIcon from '@mui/icons-material/DataObjectOutlined';
import type { PdfFieldDefinition } from '@/types/pdfTemplate.types';
import { inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';

/** Renders the option list in normal flow under the search box (a floating Popper inside a Popover misplaces it). */
function InlineListPopper({ children, open, className }: PopperProps) {
    if (!open) return null;
    return (
        <Box className={className} sx={{ mt: 1 }}>
            {children as React.ReactNode}
        </Box>
    );
}

/** An entry of a search picker: listed under its group, with an optional second line (a field's path). */
export interface PickerOption {
    key: string;
    label: string;
    group: string;
    detail?: string;
}

/** Searchable, grouped list (options of one group must be next to each other). */
export function SearchList<T extends PickerOption>({ options, onPick, autoFocusRef, placeholder }: { options: T[]; onPick: (option: T) => void; autoFocusRef?: React.Ref<HTMLInputElement>; placeholder: string }) {
    return (
        <Autocomplete<T>
            open
            autoHighlight
            options={options}
            groupBy={(o) => o.group}
            getOptionLabel={(o) => (o.detail ? `${o.label} (${o.detail})` : o.label)}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            onChange={(_e, option) => option && onPick(option)}
            renderOption={(props, o) => {
                const { key, ...rest } = props;
                return (
                    <Box component="li" key={key} {...rest} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start !important' }}>
                        <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{o.label}</Typography>
                        {o.detail && <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', fontFamily: 'monospace' }}>{o.detail}</Typography>}
                    </Box>
                );
            }}
            slots={{ popper: InlineListPopper }}
            slotProps={{ listbox: { sx: { maxHeight: 300, py: 0 } }, paper: { sx: { boxShadow: 'none', border: 0, borderRadius: 0, m: 0 } } }}
            renderInput={(params) => <TextField {...params} inputRef={autoFocusRef} size="small" placeholder={placeholder} sx={inputSx} />}
        />
    );
}

type FieldOption = PickerOption & { field: PdfFieldDefinition };

const fieldOptions = (fields: PdfFieldDefinition[]): FieldOption[] => fields.filter((f) => f.type !== 'image').map((f) => ({ key: f.path, label: f.label, group: f.group, detail: f.path, field: f }));

/** Searchable, grouped list of record fields (image fields excluded). */
export function FieldSearchList({ fields, onPick, autoFocusRef }: { fields: PdfFieldDefinition[]; onPick: (field: PdfFieldDefinition) => void; autoFocusRef?: React.Ref<HTMLInputElement> }) {
    return <SearchList options={fieldOptions(fields)} onPick={(o) => onPick(o.field)} autoFocusRef={autoFocusRef} placeholder="Search fields…" />;
}

interface PickerButtonProps {
    label: string;
    icon?: React.ReactNode;
    disabled?: boolean;
    sx?: SxProps<Theme>;
    variant?: 'button' | 'compact';
}

/** Button that opens a search list in a popover. */
export function PickerButton<T extends PickerOption>({
    options,
    onPick,
    placeholder,
    label,
    icon = <DataObjectOutlinedIcon sx={{ fontSize: 16 }} />,
    disabled,
    sx,
    variant = 'button',
}: PickerButtonProps & { options: T[]; onPick: (option: T) => void; placeholder: string }) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const searchRef = useRef<HTMLInputElement | null>(null);
    return (
        <>
            <Button
                size="small"
                variant="outlined"
                startIcon={icon}
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                    e.stopPropagation();
                    setAnchor(e.currentTarget);
                }}
                aria-haspopup="dialog"
                sx={[{ ...secondaryButtonSx, height: variant === 'compact' ? 26 : 30, fontSize: variant === 'compact' ? '0.72rem' : '0.8rem', px: 1 }, ...(Array.isArray(sx) ? sx : [sx])]}
            >
                {label}
            </Button>
            <Popover
                open={Boolean(anchor)}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                onClick={(e) => e.stopPropagation()}
                disableAutoFocus
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                slotProps={{
                    paper: { sx: { mt: 0.5, p: 1.5, width: 360, maxWidth: 'calc(100vw - 24px)', borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', boxShadow: '0 8px 24px rgba(15,23,42,0.10)' } },
                    transition: { onEntered: () => searchRef.current?.focus() },
                }}
            >
                <SearchList
                    options={options}
                    placeholder={placeholder}
                    autoFocusRef={searchRef}
                    onPick={(option) => {
                        setAnchor(null);
                        onPick(option);
                    }}
                />
            </Popover>
        </>
    );
}

/** Button that opens the field search in a popover. */
export function FieldPickerButton({ fields, onPick, label = 'Insert field', ...rest }: Omit<PickerButtonProps, 'label'> & { label?: string; fields: PdfFieldDefinition[]; onPick: (field: PdfFieldDefinition) => void }) {
    return <PickerButton options={fieldOptions(fields)} onPick={(o) => onPick(o.field)} placeholder="Search fields…" label={label} {...rest} />;
}
