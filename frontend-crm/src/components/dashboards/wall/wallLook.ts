import { dash, surface, tnum, type Sx } from '../kit/dash';

/** Text and cards of a wall, in design pixels (`wallSize.ts`). */

export const wallText = {
    name: { fontSize: 38, lineHeight: 1.2, fontWeight: 600, letterSpacing: '-0.02em', color: dash.ink },
    label: { fontSize: 28, lineHeight: 1.3, fontWeight: 500, letterSpacing: '-0.005em', color: dash.ink2 },
    figure: { fontSize: 30, lineHeight: 1.2, fontWeight: 600, letterSpacing: '-0.02em', color: dash.ink, ...tnum },
    small: { fontSize: 24, lineHeight: 1.35, color: dash.muted, ...tnum },
} as const satisfies Record<string, Sx>;

export const wallCard: Sx = { ...surface, borderRadius: '24px', position: 'relative', overflow: 'hidden' };
