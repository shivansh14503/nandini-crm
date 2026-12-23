import { useState } from 'react';
import { dash } from '../../kit/dash';

/** The colours of the parts a chart is split into. */

const CHART = 'var(--crm-chart-series-';
const mixed = (color: string, percent: number, over: string) => `color-mix(in srgb, ${color} ${percent}%, ${over})`;

/**
 * Five of the CRM's chart hues, the strongest first and each a step paler against the card, in light and in dark. The
 * steps are what keeps every two of them apart for colour-blind readers too, whichever end up side by side.
 */
export const SERIES_COLORS = [
    mixed(`${CHART}1)`, 80, dash.ink),
    mixed(`${CHART}6)`, 80, dash.ink),
    mixed(`${CHART}5)`, 80, dash.ink),
    mixed(`${CHART}2)`, 85, dash.card),
    mixed(`${CHART}3)`, 75, dash.card),
] as const;
/** What the smaller parts add up to: grey, behind all the others. */
export const OTHER_COLOR = mixed('var(--crm-chart-other)', 70, dash.card);

/** The most parts that get a colour of their own; the smaller ones are added up as Other. */
export const MOST_SERIES = SERIES_COLORS.length;

type Pins = ReadonlyMap<string, number>;
const NONE: Pins = new Map();

/** A colour for each of `keys` (at most `MOST_SERIES`): the one it had, else a free one, those never worn first. */
export function pinned(before: Pins, keys: readonly string[]): Pins {
    const taken = new Set<number>();
    const bare = keys.filter((key) => {
        const color = before.get(key);
        if (color === undefined || taken.has(color)) return true;
        taken.add(color);
        return false;
    });
    if (!bare.length) return before;
    const worn = new Set(before.values());
    const free = SERIES_COLORS.map((_, i) => i)
        .filter((i) => !taken.has(i))
        .sort((a, b) => Number(worn.has(a)) - Number(worn.has(b)) || a - b);
    return new Map([...before, ...bare.map((key, i) => [key, free[i % free.length]] as const)]);
}

/**
 * Colours that belong to what they stand for, not to its size: when another person or period is picked, what stays on the
 * chart keeps its colour. A key that isn't named here is part of Other.
 */
export function useSeriesColors(keys: readonly string[]): (key: string) => string {
    const [pins, setPins] = useState(NONE);
    const next = pinned(pins, keys);
    if (next !== pins) setPins(next);
    return (key) => (keys.includes(key) ? SERIES_COLORS[next.get(key) ?? 0] : OTHER_COLOR);
}
