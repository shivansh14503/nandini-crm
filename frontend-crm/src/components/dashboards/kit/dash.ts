// eslint-disable-next-line no-restricted-imports -- `Sx` below is the one-shape type the rule points to
import type { SystemCssProperties, SystemStyleObject } from '@mui/system';
import type { Theme } from '@mui/material';

/**
 * The look of the dashboards (fixed screens, saved dashboards, TV walls): colours, text steps and surfaces, in one
 * place. It follows the dashboard-design skill on top of the CRM's own design system: calm cards, one brand accent
 * (blue in light, green in dark), one hue for money, and warm colours only where something needs attention.
 * The colours are the `--crm-dash-*` tokens of theme/color-scale.css; never a hex here.
 */

/**
 * Styles that are spread into other styles. One shape, not MUI's `SystemStyleObject`, which is a choice of four: each
 * `...sx` of that type multiplies the shapes of the object around it by four, and a handful of spreads in one element
 * took the type check of `next build` past Node's 4 GB of memory (CRM-749).
 */
export interface Sx extends SystemCssProperties<Theme> {
    /** Selectors, media queries and CSS variables. */
    [nested: `${'&' | '@' | '.' | ':' | '[' | '--'}${string}`]: SystemStyleObject<Theme> | string | number | undefined;
}

const token = (name: string) => `var(--crm-dash-${name})`;

export const dash = {
    page: 'var(--mui-palette-background-default)',
    card: 'var(--mui-palette-background-paper)',
    soft: token('soft'),
    line: token('line'),
    lineStrong: token('line-strong'),
    track: token('track'),
    /** Text: figures and titles, secondary text, labels and hints. */
    ink: token('ink'),
    ink2: token('ink-2'),
    muted: token('muted'),
    /** Marks and their text. `accent` counts and selects, `money` is an amount. */
    accent: token('accent'),
    accentText: token('accent-text'),
    money: token('money'),
    moneyText: token('money-text'),
    /** About to go wrong, and wrong. In dark mode brand green and red can look alike: give these a shape or a word too. */
    warn: token('warn'),
    warnText: token('warn-text'),
    bad: token('bad'),
    badText: token('bad-text'),
    goodText: token('good-text'),
    /** The period before. */
    prev: token('prev'),
    tip: token('tip'),
    tipInk: token('tip-ink'),
    tipMuted: token('tip-muted'),
    shadowCard: token('shadow-card'),
    shadowPop: token('shadow-pop'),
} as const;

/** What a mark stands for. */
export type Hue = 'accent' | 'money' | 'warn' | 'bad' | 'prev' | 'muted';
export const hueMark = (hue: Hue) => dash[hue];
export const hueText = (hue: Hue) => (hue === 'accent' ? dash.accentText : hue === 'money' ? dash.moneyText : hue === 'warn' ? dash.warnText : hue === 'bad' ? dash.badText : dash.muted);

/** A colour over whatever is under it, so one tint works in light and dark. */
export const tint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

/** A colour's light wash over the card, not see-through: for a surface on the page itself, or a bar with another one behind it. */
export const wash = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, ${dash.card})`;

/** Diagonal stripes: a problem inside a healthy bar, told apart without colour. */
export const hatch = (color: string) => `repeating-linear-gradient(135deg, ${color} 0 2px, ${tint(color, 28)} 2px 6px)`;

/** Hover, focus and selection fade; a chart moves from its old values to its new ones. Both stop for reduced motion. */
export const HOVER = '140ms ease-out';
export const MORPH = '360ms ease-in-out';
export const stillSx: Sx = { '@media (prefers-reduced-motion: reduce)': { transitionDuration: '1ms !important', animation: 'none !important' } };

export const tnum: Sx = { fontVariantNumeric: 'tabular-nums' };
/** One line that ends in "…" when it doesn't fit. */
export const ellipsis: Sx = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
/** Read by screen readers only. */
export const srOnly: Sx = { position: 'absolute', width: '1px', height: '1px', m: '-1px', p: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 };

export const type = {
    /** A tile's or a card's figure. */
    value: { fontSize: '1.875rem', lineHeight: 1.2, fontWeight: 600, letterSpacing: '-0.03em', color: dash.ink, ...tnum },
    title: { fontSize: '0.9375rem', lineHeight: 1.35, fontWeight: 600, letterSpacing: '-0.01em', color: dash.ink },
    body: { fontSize: '0.875rem', lineHeight: 1.4, color: dash.ink },
    label: { fontSize: '0.8125rem', lineHeight: 1.4, color: dash.ink2 },
    small: { fontSize: '0.75rem', lineHeight: 1.35, color: dash.muted },
} as const satisfies Record<string, Sx>;

/** Drawn as a shadow, which follows round corners. Windows' high contrast draws no shadows, but every outline, also one that can't be seen. */
export const focusRing: Sx = { outline: 'none', '&:focus-visible': { outline: '2px solid transparent', boxShadow: `0 0 0 2px ${dash.card}, 0 0 0 4px ${tint(dash.accent, 70)}` } };

/** A bare `<button>`. */
export const plainButton: Sx = { appearance: 'none', m: 0, p: 0, border: 0, background: 'none', font: 'inherit', color: 'inherit', textAlign: 'inherit', cursor: 'pointer', ...focusRing };

export const surface: Sx = { backgroundColor: dash.card, border: `1px solid ${dash.line}`, borderRadius: '16px', boxShadow: dash.shadowCard, minWidth: 0 };

/** A pressed tile: a soft fill and a faint ring, never an underline or a coloured edge. */
export const pressedSx = (hue: Hue = 'accent'): Sx => ({
    backgroundColor: tint(hueMark(hue), hue === 'money' ? 7 : 6),
    boxShadow: `inset 0 0 0 1px ${tint(hueMark(hue), hue === 'money' ? 28 : 24)}`,
});

/** Old numbers while new ones are read: visible, but not to be used. */
export const staleSx = (stale: boolean): Sx => ({ transition: `opacity ${HOVER}`, ...(stale ? { opacity: 0.45, pointerEvents: 'none' } : {}), ...stillSx });
