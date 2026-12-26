'use client';

import type { MouseEvent, ReactNode } from 'react';
import Link from 'next/link';
import type { SvgIconComponent } from '@mui/icons-material';
import { Box } from '@mui/material';
import { dash, focusRing, HOVER, plainButton, stillSx, type Sx } from '@/components/dashboards/kit/dash';

export interface RowButtonProps {
    children: ReactNode;
    Icon?: SvgIconComponent;
    /** What it does to which row, for screen readers. */
    label: string;
    tip?: string;
    disabled?: boolean;
    sx?: Sx;
}

/** A small outlined button at the end of a row of a list: a link where it leads to a page, a button where it does something. */
export function RowButton({ children, Icon, label, tip, disabled, sx, ...does }: RowButtonProps & ({ href: string } | { onClick: (event: MouseEvent<HTMLElement>) => void })) {
    return (
        <Box
            {...('href' in does ? { component: Link, href: does.href } : { component: 'button', type: 'button', disabled, onClick: does.onClick })}
            aria-label={label}
            data-tip={tip}
            sx={{
                ...plainButton,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                flexShrink: 0,
                minHeight: 28,
                px: '9px',
                borderRadius: '7px',
                border: `1px solid ${dash.lineStrong}`,
                backgroundColor: dash.card,
                color: dash.ink2,
                fontSize: '0.75rem',
                fontWeight: 600,
                textDecoration: 'none',
                whiteSpace: 'nowrap',
                transition: `border-color ${HOVER}, background-color ${HOVER}, color ${HOVER}`,
                '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                '&:disabled': { opacity: 0.55, cursor: 'default' },
                '@media (pointer: coarse)': { minHeight: 40, px: '14px' },
                ...focusRing,
                ...stillSx,
                ...sx,
            }}
        >
            {Icon && <Icon aria-hidden sx={{ fontSize: 14 }} />}
            {children}
        </Box>
    );
}
