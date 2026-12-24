import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, tint } from '@/components/dashboards/kit/dash';
import type { PulseState } from '@/types/pulseScreens.types';

/** The small signs of the Pulse screens. Each has a shape of its own, so none is told by its colour alone. */

export type Mark = PulseState | 'attention';

const SHAPES: Record<Mark, ReactNode> = {
    active: <circle cx="6" cy="6" r="4.5" fill="var(--mui-palette-success-main)" />,
    idle: <path d="M4 2.5v7M8 2.5v7" stroke={dash.ink2} strokeWidth="1.8" strokeLinecap="round" />,
    offline: <circle cx="6" cy="6" r="4" fill="none" stroke={dash.ink2} strokeWidth="1.6" />,
    leave: <path d="M2.5 6h7" stroke={dash.ink2} strokeWidth="1.8" strokeLinecap="round" />,
    attention: <path d="M6 1.2 11.3 10.8H.7Z" fill={dash.warn} />,
};

export const StateMark = ({ mark, size = 12 }: { mark: Mark; size?: number }) => (
    <Box component="svg" aria-hidden data-ink viewBox="0 0 12 12" sx={{ width: size, height: size, flexShrink: 0, display: 'block' }}>
        {SHAPES[mark]}
    </Box>
);

/** Something that needs attention, in two or three words. `dashed` for what isn't there. */
export const WarnChip = ({ children, dashed = false, tip }: { children: ReactNode; dashed?: boolean; tip?: string }) => (
    <Box
        component="span"
        data-tip={tip}
        sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            flexShrink: 0,
            px: '8px',
            py: '1px',
            borderRadius: '99px',
            border: `1px ${dashed ? 'dashed' : 'solid'} ${dashed ? dash.warn : 'transparent'}`,
            backgroundColor: tint(dash.warn, 15),
            color: dash.warnText,
            fontSize: '0.75rem',
            fontWeight: 700,
            lineHeight: 1.5,
            whiteSpace: 'nowrap',
            fontVariantNumeric: 'tabular-nums',
        }}
    >
        <StateMark mark="attention" size={10} />
        {children}
    </Box>
);
