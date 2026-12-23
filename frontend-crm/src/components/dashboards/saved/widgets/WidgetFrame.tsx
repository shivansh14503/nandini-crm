'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import type { SvgIconComponent } from '@mui/icons-material';
import { Box } from '@mui/material';
import { CARD_PAD } from '../../kit/Card';
import { dash, ellipsis, focusRing, HOVER, staleSx, surface, tnum, type, type Sx } from '../../kit/dash';
import { EmptyNote, Ghost } from '../../kit/States';

export interface WidgetFrameProps {
    /** The widget's name; also the card's name for screen readers. */
    title: string;
    /** The page that shows all of it: the heading leads there. */
    href?: string;
    /** What it shows, in the heading's tooltip. */
    tip?: string;
    /** A figure that belongs to the heading. */
    figure?: ReactNode;
    /** A word on what the page's people or period didn't reach. */
    notes?: ReactNode;
    /** At the right end of the heading. */
    aside?: ReactNode;
    children: ReactNode;
    /** Old numbers while others are being read. */
    stale?: boolean;
    /** Rows that run to the card's edges bring their own side padding. */
    flush?: boolean;
}

/** The card of a widget that has a page of its own behind it: the kit's card, with a heading that leads there. */
export function WidgetFrame({ title, href, tip, figure, notes, aside, children, stale = false, flush = false }: WidgetFrameProps) {
    return (
        <Box component="section" aria-label={title} sx={{ ...surface, display: 'flex', flexDirection: 'column', pt: '14px', pb: flush ? '8px' : CARD_PAD }}>
            <Box sx={{ minHeight: 32, mb: '10px', px: CARD_PAD, display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                {/* What doesn't fit beside a long name goes under it; the buttons stay where they are. */}
                <Box sx={{ flex: 1, minWidth: 0, minHeight: 32, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '10px', rowGap: '2px' }}>
                    <Box component="h2" sx={{ m: 0, minWidth: 0, maxWidth: '100%', ...type.title }}>
                        {href ? (
                            <Box
                                component={Link}
                                href={href}
                                data-tip={tip}
                                sx={{ ...ellipsis, display: 'block', color: 'inherit', textDecoration: 'none', borderRadius: '6px', transition: `color ${HOVER}`, '&:hover': { color: 'var(--crm-text-blue-700)' }, ...focusRing }}
                            >
                                {title}
                            </Box>
                        ) : (
                            <Box component="span" data-tip={tip} sx={{ ...ellipsis, display: 'block' }}>
                                {title}
                            </Box>
                        )}
                    </Box>
                    {figure && <Box sx={{ ...type.label, ...tnum, color: dash.muted }}>{figure}</Box>}
                    {notes}
                </Box>
                {aside && <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0, height: 32 }}>{aside}</Box>}
            </Box>
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', px: flush ? 0 : CARD_PAD, ...staleSx(stale) }}>{children}</Box>
        </Box>
    );
}

/** A word in the heading, with the reason in its tooltip. */
export const NoteChip = ({ label, tip }: { label: string; tip: string }) => (
    <Box component="span" data-tip={tip} sx={{ display: 'inline-flex', alignItems: 'center', height: 22, px: '8px', borderRadius: '7px', backgroundColor: dash.soft, ...type.small, fontWeight: 500, whiteSpace: 'nowrap' }}>
        {label}
    </Box>
);

/** A widget that can't show anything, and why in a few words. */
export const QuietCard = ({ title, href, Icon, children }: Pick<WidgetFrameProps, 'title' | 'href'> & { Icon: SvgIconComponent; children: string }) => (
    <WidgetFrame title={title} href={href}>
        <EmptyNote Icon={Icon} title={children} />
    </WidgetFrame>
);

/** The shape of what is coming, while it is read for the first time. */
export function GhostRows({ rows, height = 44, sx }: { rows: number; height?: number; sx?: Sx }) {
    return (
        <Box aria-hidden sx={sx}>
            {Array.from({ length: rows }, (_, i) => (
                <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: '12px', height }}>
                    <Ghost sx={{ height: 12, flex: 1, maxWidth: `${64 - ((i * 17) % 30)}%` }} />
                    <Ghost sx={{ width: 52, height: 12, ml: 'auto' }} />
                </Box>
            ))}
        </Box>
    );
}
