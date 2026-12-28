import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, tint } from '@/components/dashboards/kit/dash';
import type { HealthLevel } from '@/types/customer360.types';
import { LEVEL_WORD } from '../words';

const GOOD = 'var(--mui-palette-success-main)';
const LOOKS: Readonly<Record<HealthLevel, { mark: string; text: string; fill: string; shape: ReactNode }>> = {
    risk: { mark: dash.bad, text: dash.badText, fill: tint(dash.bad, 15), shape: <path d="M6 1.2 11.3 10.8H.7Z" fill="currentColor" /> },
    watch: { mark: dash.warn, text: dash.warnText, fill: tint(dash.warn, 15), shape: <path d="M6 1.2 11.3 10.8H.7Z" fill="currentColor" /> },
    good: { mark: dash.goodText, text: dash.goodText, fill: tint(GOOD, 15), shape: <path d="m2 6.4 2.8 2.8L10 3.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /> },
    new: { mark: dash.ink2, text: dash.ink2, fill: dash.track, shape: <circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" /> },
};

/** What the part of a bar that stands for a level is filled with. */
export const levelFill = (level: HealthLevel) => (level === 'good' ? tint(GOOD, 34) : level === 'new' ? dash.prev : LOOKS[level].mark);

/** The sign of a level: a shape as well as a colour. */
export const HealthMark = ({ level, size = 10 }: { level: HealthLevel; size?: number }) => (
    <Box component="svg" aria-hidden data-ink viewBox="0 0 12 12" sx={{ width: size, height: size, flexShrink: 0, display: 'block', color: LOOKS[level].mark }}>
        {LOOKS[level].shape}
    </Box>
);

/** How a customer is doing, in a word. */
export function HealthChip({ level, large = false }: { level: HealthLevel; large?: boolean }) {
    const { text, fill } = LOOKS[level];
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: large ? '7px' : '5px',
                flexShrink: 0,
                px: large ? '13px' : '8px',
                py: large ? '4px' : '1px',
                borderRadius: '99px',
                backgroundColor: fill,
                color: text,
                fontSize: large ? '0.875rem' : '0.75rem',
                fontWeight: 700,
                lineHeight: 1.5,
                whiteSpace: 'nowrap',
            }}
        >
            {level !== 'new' && <HealthMark level={level} size={large ? 12 : 10} />}
            {LEVEL_WORD[level]}
        </Box>
    );
}
