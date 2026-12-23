'use client';

import { Box } from '@mui/material';
import { dash, ellipsis, focusRing, HOVER, MORPH, pressedSx, stillSx, tint, tnum, type } from './dash';
import { Figure } from './Figure';
import { exactFigure, plural } from './numbers';

export interface SplitPart<K extends string> {
    key: K;
    label: string;
    amount: number;
    count: number;
    /** A colour, or stripes of one (`hatch`) for a part that is a problem. */
    fill: string;
    /** A line more in its tooltip: what is left out of the amount, what the part means. */
    note?: string;
}

export interface SplitBarProps<K extends string> {
    /** What is split, for screen readers. */
    label: string;
    parts: readonly SplitPart<K>[];
    /** What one of `count` is: `contract`. */
    noun: string;
    /** The part the list below is filtered to. */
    value: K | null;
    /** Null = back to all of it. */
    onChange: (key: K | null) => void;
}

/**
 * An amount split into a few ordered parts: slim pills as wide as their share, and under them each part's count and
 * amount, which filter the list below. Widths follow the amounts, or the counts when nothing has an amount.
 */
export function SplitBar<K extends string>({ label, parts, noun, value, onChange }: SplitBarProps<K>) {
    const byAmount = parts.some((part) => part.amount > 0);
    const weigh = (part: SplitPart<K>) => (byAmount ? part.amount : part.count);
    const filled = parts.filter((part) => weigh(part) > 0);
    return (
        <Box role="group" aria-label={label} sx={{ mb: '10px' }}>
            <Box aria-hidden sx={{ display: 'flex', gap: '4px', height: 10, mb: '8px' }}>
                {filled.length ? (
                    filled.map((part) => (
                        <Box
                            key={part.key}
                            sx={{ minWidth: 10, borderRadius: '5px', transition: `flex-grow ${MORPH}, opacity ${HOVER}`, opacity: value === null || value === part.key ? 1 : 0.3, ...stillSx }}
                            style={{ flexGrow: weigh(part), flexBasis: 0, background: part.fill }}
                        />
                    ))
                ) : (
                    <Box sx={{ flex: 1, borderRadius: '5px', backgroundColor: dash.track }} />
                )}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: `repeat(${parts.length}, minmax(0, 1fr))` }, gap: '4px', mx: '-8px' }}>
                {parts.map((part) => {
                    const on = value === part.key;
                    return (
                        <Box
                            key={part.key}
                            component="button"
                            type="button"
                            aria-pressed={on}
                            aria-label={`${part.label}: ${plural(part.count, noun)}, ${exactFigure(part.amount, true)}`}
                            data-tip={`${exactFigure(part.amount, true)}\n${plural(part.count, noun)}${part.note ? `\n${part.note}` : ''}`}
                            onClick={() => onChange(on ? null : part.key)}
                            sx={{
                                appearance: 'none',
                                border: 0,
                                background: 'none',
                                font: 'inherit',
                                color: 'inherit',
                                textAlign: 'left',
                                cursor: 'pointer',
                                minWidth: 0,
                                px: '8px',
                                py: '6px',
                                borderRadius: '10px',
                                transition: `background-color ${HOVER}`,
                                '&:hover': { backgroundColor: tint(dash.accent, 6) },
                                ...(on ? pressedSx('accent') : {}),
                                ...focusRing,
                            }}
                        >
                            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '6px', ...type.small }}>
                                <Box component="span" aria-hidden sx={{ width: 9, height: 9, borderRadius: '3px', flexShrink: 0 }} style={{ background: part.fill }} />
                                <Box component="span" sx={ellipsis}>
                                    {part.label}
                                </Box>
                            </Box>
                            <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', gap: '6px', ...tnum }}>
                                <Figure value={part.amount} money sx={{ fontSize: '1rem', fontWeight: 600, letterSpacing: '-0.02em', color: dash.ink }} />
                                <Box component="span" sx={type.small}>
                                    {part.count}
                                </Box>
                            </Box>
                        </Box>
                    );
                })}
            </Box>
        </Box>
    );
}
