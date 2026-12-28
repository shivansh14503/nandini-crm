import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { PAD } from '@/components/customer-360/kit';
import { dash, ellipsis, hatch, MORPH, stillSx, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { SignChip, type SignTone } from '@/components/dashboards/kit/SignChip';
import type { LoadLevel } from '@/types/employee360.types';
import { LOAD_WORD } from './words';

/** The small pieces of the employee pages. */

const at = (share: number) => `${100 * Math.max(0, Math.min(1, share))}%`;

export interface MarkedBarProps {
    /** 0 to 1. */
    share: number;
    /** Where the others are, or an even pace would be by now: a line across. */
    mark?: number | null;
    /** Behind it: warm, and striped so it is told apart without colour. */
    behind?: boolean;
    sx?: Sx;
}

/** A share as a thin bar, with a line where it should be. Decorative: say the numbers beside it. */
export const MarkedBar = ({ share, mark = null, behind = false, sx }: MarkedBarProps) => (
    <Box component="span" aria-hidden data-ink sx={{ position: 'relative', display: 'block', height: 5, borderRadius: '3px', backgroundColor: dash.track, ...sx }}>
        <Box component="span" sx={{ position: 'absolute', inset: '0 auto 0 0', borderRadius: '3px', background: behind ? hatch(dash.warn) : dash.accent, transition: `width ${MORPH}`, ...stillSx }} style={{ width: share > 0 ? `max(${at(share)}, 3px)` : 0 }} />
        {mark !== null && <Box component="span" sx={{ position: 'absolute', top: -3, bottom: -3, width: '2px', borderRadius: '1px', backgroundColor: dash.ink, boxShadow: `0 0 0 1px ${dash.card}` }} style={{ left: `min(${at(mark)}, calc(100% - 2px))` }} />}
    </Box>
);

/** What the line across a `MarkedBar` is, for a legend. */
export const MarkSwatch = () => <Box component="span" aria-hidden data-ink sx={{ width: '2px', height: 12, borderRadius: '1px', backgroundColor: dash.ink }} />;

export interface BarRowProps extends Omit<MarkedBarProps, 'sx'> {
    label: string;
    /** Before the figure, in few words. */
    note?: ReactNode;
    figure: ReactNode;
    tip: string;
    /** Before all of it: an icon tile. */
    icon?: ReactNode;
}

/** A row with what it is, how much, and a bar under both. */
export const BarRow = ({ label, note, figure, tip, icon, ...bar }: BarRowProps) => (
    <Box component="li" data-tip={tip} sx={{ display: 'flex', alignItems: 'center', gap: '12px', px: PAD, py: '10px' }}>
        {icon}
        <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '14px', mb: '7px', fontSize: '0.8125rem', lineHeight: 1.5, color: dash.ink, ...tnum }}>
                <Box component="span" sx={{ flex: 1, ...ellipsis }}>
                    {label}
                </Box>
                {note && <Box component="span" sx={{ ...type.small, color: dash.ink2, whiteSpace: 'nowrap' }}>{note}</Box>}
                <Box component="span" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {figure}
                </Box>
            </Box>
            <MarkedBar {...bar} />
        </Box>
    </Box>
);

const LOAD_TONES: Readonly<Record<LoadLevel, SignTone>> = { heavy: 'warn', normal: 'good', light: 'quiet' };

/** How much somebody has to do beside the others of their team, in a word. */
export const LoadChip = ({ level, large, tip }: { level: LoadLevel; large?: boolean; tip?: string }) => (
    <SignChip tone={LOAD_TONES[level]} large={large} tip={tip}>
        {LOAD_WORD[level]}
    </SignChip>
);

/** `BarRow`s with a line under each: a card may be taller than its rows. */
export const barListSx: Sx = { listStyle: 'none', m: 0, p: 0, '& > li': { borderBottom: `1px solid ${dash.line}` } };
