'use client';

import type { ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import { Box } from '@mui/material';
import { CardHeading, useCardName, type CardHeadingProps } from './CardHeading';
import { dash, ellipsis, focusRing, HOVER, staleSx, stillSx, surface, tint, type, type Sx } from './dash';
import { EmptyNote } from './States';

export interface CardProps extends CardHeadingProps {
    children: ReactNode;
    /** Rows that run to the card's edges bring their own side padding. */
    flush?: boolean;
}

export const CARD_PAD = { xs: '16px', md: '20px' } as const;

/** A panel of a dashboard: its heading is also its name for screen readers. */
export function Card({ children, stale = false, flush = false, sx, ...heading }: CardProps) {
    return (
        <Box component="section" aria-label={useCardName(heading.title)} sx={{ ...surface, display: 'flex', flexDirection: 'column', pt: '14px', pb: flush ? '8px' : CARD_PAD, ...sx }}>
            <CardHeading {...heading} stale={stale} sx={{ mb: '10px', px: CARD_PAD }} />
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', px: flush ? 0 : CARD_PAD, ...staleSx(stale) }}>{children}</Box>
        </Box>
    );
}

/** A card that can't show anything, and why in a few words. */
export const QuietCard = ({ title, href, Icon, children }: Pick<CardProps, 'title' | 'href'> & { Icon: SvgIconComponent; children: string }) => (
    <Card title={title} href={href}>
        <EmptyNote Icon={Icon} title={children} />
    </Card>
);

/** A word in the heading, with the reason in its tooltip. */
export const NoteChip = ({ label, tip }: { label: string; tip: string }) => (
    <Box component="span" data-tip={tip} sx={{ display: 'inline-flex', alignItems: 'center', height: 22, px: '8px', borderRadius: '7px', backgroundColor: dash.soft, ...type.small, fontWeight: 500, whiteSpace: 'nowrap' }}>
        {label}
    </Box>
);

export interface Segment<K extends string> {
    key: K;
    label: string;
    count?: number;
    /** What it means, in the tooltip. */
    tip?: string;
}

export interface SegmentedProps<K extends string> {
    /** What is being picked, for screen readers. */
    label: string;
    items: readonly Segment<K>[];
    value: K;
    onChange: (key: K) => void;
    /** Their counts are old ones, while others are being read. */
    stale?: boolean;
    sx?: Sx;
}

/** Two views: as wide as their labels while all of them stand in one row, else each half of a row of their own. */
const pairSx: Sx = { flex: '1 1 auto', display: 'flex', gap: '2px', '& > button': { flex: '1 1 50%', minWidth: 'max-content', maxWidth: '50%', justifyContent: 'center' } };

/** A few views of one card, side by side. On a narrow card the labels of two shrink; more of them stand two by two, and keep their letters. */
export function Segmented<K extends string>({ label, items, value, onChange, stale = false, sx }: SegmentedProps<K>) {
    const views = items.map((item) => {
        const on = item.key === value;
        return (
            <Box
                key={item.key}
                component="button"
                type="button"
                aria-pressed={on}
                data-tip={item.tip}
                onClick={() => onChange(item.key)}
                sx={{
                    appearance: 'none',
                    border: 0,
                    font: 'inherit',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    minWidth: 0,
                    minHeight: 28,
                    px: '10px',
                    borderRadius: '7px',
                    fontSize: '0.8125rem',
                    fontWeight: on ? 600 : 500,
                    color: on ? 'var(--crm-text-blue-900)' : dash.ink2,
                    backgroundColor: on ? dash.card : 'transparent',
                    boxShadow: on ? `0 0 0 1px ${dash.line}, ${dash.shadowCard}` : 'none',
                    transition: `background-color ${HOVER}, color ${HOVER}`,
                    '&:hover': on ? {} : { color: 'var(--crm-text-blue-700)', backgroundColor: tint(dash.accent, 7) },
                    // A finger needs more room than a pointer.
                    '@media (pointer: coarse)': { minHeight: 34 },
                    ...focusRing,
                    ...stillSx,
                }}
            >
                <Box component="span" sx={ellipsis}>
                    {item.label}
                </Box>
                {item.count !== undefined && (
                    <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 500, color: dash.muted, ...staleSx(stale) }}>
                        {item.count}
                    </Box>
                )}
            </Box>
        );
    });
    const several = views.length > 2;
    return (
        <Box role="group" aria-label={label} sx={{ display: 'inline-flex', flexWrap: several ? 'wrap' : 'nowrap', maxWidth: '100%', minWidth: 0, p: '3px', gap: '2px', borderRadius: '10px', backgroundColor: dash.soft, ...sx }}>
            {several
                ? Array.from({ length: Math.ceil(views.length / 2) }, (_, i) => (
                      <Box key={i} component="span" sx={pairSx}>
                          {views.slice(2 * i, 2 * i + 2)}
                      </Box>
                  ))
                : views}
        </Box>
    );
}

/** What a colour of a chart stands for. */
export function LegendItem({ mark, children }: { mark: ReactNode; children: ReactNode }) {
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', ...type.small, whiteSpace: 'nowrap' }}>
            {mark}
            {children}
        </Box>
    );
}

/** A square of a colour, a bar cap or a line for `LegendItem`. */
export const Swatch = ({ sx }: { sx: Sx }) => <Box component="span" aria-hidden data-ink sx={{ width: 10, height: 10, borderRadius: '3px', flexShrink: 0, ...sx }} />;

/** A quiet button at the end of a card's list: `Show all 34`. */
export function MoreButton({ children, onClick, press, sx }: { children: ReactNode; onClick: () => void; /** It says nothing by itself, so a wall leaves it out. */ press?: boolean; sx?: Sx }) {
    return (
        <Box
            component="button"
            type="button"
            data-press={press || undefined}
            onClick={onClick}
            sx={{
                appearance: 'none',
                border: 0,
                background: 'none',
                font: 'inherit',
                cursor: 'pointer',
                alignSelf: 'flex-start',
                minHeight: 34,
                mt: '4px',
                px: '10px',
                borderRadius: '8px',
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: dash.accentText,
                transition: `background-color ${HOVER}`,
                '&:hover': { backgroundColor: tint(dash.accent, 9) },
                ...focusRing,
                ...sx,
            }}
        >
            {children}
        </Box>
    );
}
