'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Box } from '@mui/material';
import { fmtCount } from '@/utils/formats';
import { MoreButton } from '../../kit/Card';
import { dash, focusRing, HOVER, tint, type Sx } from '../../kit/dash';
import { useShowAll } from '../../kit/useShowAll';

/** A list this long is opened in full on the card; a longer one on the page that has all of it, where there is one. */
const IN_PLACE = 40;

interface More {
    /** How many there are; 0 = all of them are shown. */
    count: number;
    onAll: () => void;
}

/** The first rows of a list, and what its "Show all" needs. */
export function useRowLimit<R>(rows: readonly R[], limit: number): [shown: readonly R[], more: More] {
    const [all, showAll] = useShowAll(limit);
    // One hidden row is worth its place more than a button that says so.
    const open = all || rows.length <= limit + 1;
    return [open ? rows : rows.slice(0, limit), { count: open ? 0 : rows.length, onAll: showAll }];
}

export const MoreRows = ({ count, onAll, href, sx }: More & { href?: string; sx?: Sx }) =>
    count === 0 ? null : !href || count <= IN_PLACE ? (
        <MoreButton onClick={onAll} sx={{ ml: '-10px', ...sx }}>
            Show all {fmtCount(count)}
        </MoreButton>
    ) : (
        <MoreLink href={href} sx={sx}>
            See all {fmtCount(count)}
        </MoreLink>
    );

/** The same quiet button as a link: the rest is on another page. */
export const MoreLink = ({ href, children, sx }: { href: string; children: ReactNode; sx?: Sx }) => (
    <Box
        component={Link}
        href={href}
        sx={{
            alignSelf: 'flex-start',
            display: 'inline-flex',
            alignItems: 'center',
            minHeight: 34,
            mt: '4px',
            ml: '-10px',
            px: '10px',
            borderRadius: '8px',
            fontSize: '0.8125rem',
            fontWeight: 600,
            color: dash.accentText,
            textDecoration: 'none',
            transition: `background-color ${HOVER}`,
            '&:hover': { backgroundColor: tint(dash.accent, 9) },
            ...focusRing,
            ...sx,
        }}
    >
        {children}
    </Box>
);
