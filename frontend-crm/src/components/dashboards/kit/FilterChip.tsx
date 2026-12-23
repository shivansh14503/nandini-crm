'use client';

import { Chip } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { dash, tint } from './dash';

/** What a list is narrowed to, with a cross that takes it off again. */
export const FilterChip = ({ label, onClear }: { label: string; onClear: () => void }) => (
    <Chip
        label={label}
        onDelete={onClear}
        deleteIcon={<CloseIcon aria-label={`Clear ${label}`} />}
        sx={{ height: 30, borderRadius: '9px', fontSize: '0.8125rem', fontWeight: 600, maxWidth: '100%', color: dash.ink, backgroundColor: tint(dash.accent, 11), '& .MuiChip-deleteIcon': { fontSize: 16, color: dash.muted, '&:hover': { color: dash.ink } } }}
    />
);
