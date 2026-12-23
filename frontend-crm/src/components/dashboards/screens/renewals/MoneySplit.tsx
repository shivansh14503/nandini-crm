'use client';

import { Box } from '@mui/material';
import { fmtCount } from '@/utils/formats';
import { dash, ellipsis, HOVER, MORPH, plainButton, pressedSx, stillSx, tint, tnum, type } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { exactMoney, plural, shareText } from '../../kit/numbers';

export interface MoneyPart<K extends string> {
    key: K;
    label: string;
    count: number;
    /** Null = none of its records has a value: `—`, never ₹0. */
    amount: number | null;
    /** A colour, or stripes of one (`hatch`) for a part that is a problem. */
    fill: string;
    /** The last lines of its tooltip: what it is, then what isn't in the amount. */
    notes: readonly string[];
    /** What the list says when the part holds nothing. */
    none: string;
}

export interface MoneySplitProps<K extends string> {
    /** What is split, for screen readers. */
    label: string;
    parts: readonly MoneyPart<K>[];
    /** What one of `count` is: `contract`. */
    noun: string;
    /** The part the list below is narrowed to. */
    value: K | null;
    /** Null = back to all of it. */
    onChange: (key: K | null) => void;
}

/** Under this width of the card the parts stand two by two. */
const NARROW = '@container (max-width: 419px)';

/**
 * An amount split into a few parts in order: slim pills as wide as their share, and under them each part's amount and
 * count. A press on either narrows the list below. Widths follow the counts when nothing has an amount, and records without
 * one still show as the narrowest pill.
 */
export function MoneySplit<K extends string>({ label, parts, noun, value, onChange }: MoneySplitProps<K>) {
    const amounts = parts.reduce((sum, part) => sum + (part.amount ?? 0), 0);
    const total = amounts > 0 ? amounts : parts.reduce((sum, part) => sum + part.count, 0);
    const weigh = (part: MoneyPart<K>) => (amounts > 0 ? (part.amount ?? 0) : part.count);
    const filled = parts.filter((part) => part.count > 0);
    const tipOf = (part: MoneyPart<K>) => [part.amount === null ? '—' : exactMoney(part.amount), [plural(part.count, noun), weigh(part) > 0 && shareText(weigh(part), total)].filter(Boolean).join(' · '), ...part.notes].join('\n');
    const press = (part: MoneyPart<K>) => onChange(value === part.key ? null : part.key);
    return (
        <Box role="group" aria-label={label} sx={{ containerType: 'inline-size', mb: '10px' }}>
            {/* The buttons below say and do the same: for the keyboard and screen readers those are enough. */}
            <Box aria-hidden data-ink sx={{ display: 'flex', gap: '4px', height: 10, mb: '8px' }}>
                {filled.length ? (
                    filled.map((part) => (
                        <Box
                            key={part.key}
                            data-tip={tipOf(part)}
                            onClick={() => press(part)}
                            sx={{
                                position: 'relative',
                                minWidth: 10,
                                borderRadius: '5px',
                                cursor: 'pointer',
                                transition: `flex-grow ${MORPH}, opacity ${HOVER}`,
                                // Easier to hit than ten pixels.
                                '&::after': { content: '""', position: 'absolute', inset: '-8px 0' },
                                ...stillSx,
                            }}
                            style={{ flexGrow: weigh(part), flexBasis: 0, background: part.fill, opacity: value === null || value === part.key ? 1 : 0.3 }}
                        />
                    ))
                ) : (
                    <Box sx={{ flex: 1, borderRadius: '5px', backgroundColor: dash.track }} />
                )}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${parts.length}, minmax(0, 1fr))`, gap: '4px', mx: '-8px', [NARROW]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } }}>
                {parts.map((part) => {
                    const on = value === part.key;
                    return (
                        <Box
                            key={part.key}
                            component="button"
                            type="button"
                            aria-pressed={on}
                            aria-label={`${part.label}: ${part.amount === null ? 'no value' : exactMoney(part.amount)}, ${plural(part.count, noun)}`}
                            data-tip={tipOf(part)}
                            onClick={() => press(part)}
                            sx={{ ...plainButton, minWidth: 0, px: '8px', py: '6px', borderRadius: '10px', transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 6) }, ...(on ? pressedSx('accent') : {}) }}
                        >
                            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '6px', ...type.small, ...(on ? { color: dash.ink, fontWeight: 600 } : {}) }}>
                                <Box component="span" aria-hidden data-ink sx={{ width: 9, height: 9, borderRadius: '3px', flexShrink: 0 }} style={{ background: part.fill }} />
                                <Box component="span" sx={ellipsis}>
                                    {part.label}
                                </Box>
                            </Box>
                            <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', gap: '6px', fontSize: '1rem', fontWeight: 600, letterSpacing: '-0.02em', color: dash.ink, ...tnum }}>
                                {part.count === 0 ? (
                                    <Box component="span" sx={{ color: dash.muted, fontWeight: 500 }}>
                                        0
                                    </Box>
                                ) : (
                                    <>
                                        {part.amount === null ? '—' : <Figure value={part.amount} money />}
                                        <Box component="span" sx={{ ...type.small, letterSpacing: 0 }}>
                                            {fmtCount(part.count)}
                                        </Box>
                                    </>
                                )}
                            </Box>
                        </Box>
                    );
                })}
            </Box>
        </Box>
    );
}
