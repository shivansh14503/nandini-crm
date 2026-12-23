'use client';

import CloseIcon from '@mui/icons-material/Close';
import { Box } from '@mui/material';
import { dash, ellipsis, HOVER, plainButton, stillSx, tint, type } from './dash';

/** What a list is narrowed to; a press takes it off again. */
export const FilterChip = ({ label, onClear }: { label: string; onClear: () => void }) => (
    <Box
        component="button"
        type="button"
        onClick={onClear}
        aria-label={`Clear ${label}`}
        sx={{
            ...plainButton,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            maxWidth: '100%',
            height: 32,
            pl: '11px',
            pr: '8px',
            borderRadius: '9px',
            ...type.label,
            fontWeight: 600,
            color: dash.ink,
            backgroundColor: tint(dash.accent, 11),
            transition: `background-color ${HOVER}`,
            '&:hover': { backgroundColor: tint(dash.accent, 19) },
            '@media (pointer: coarse)': { height: 40 },
            ...stillSx,
        }}
    >
        <Box component="span" sx={ellipsis}>
            {label}
        </Box>
        <CloseIcon aria-hidden sx={{ fontSize: 16, flexShrink: 0, color: dash.muted }} />
    </Box>
);
