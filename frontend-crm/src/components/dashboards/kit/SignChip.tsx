import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, tint } from './dash';

/** What a sign says: wrong, about to go wrong, fine, or nothing either way. */
export type SignTone = 'bad' | 'warn' | 'good' | 'quiet';

export const GOOD_MARK = 'var(--mui-palette-success-main)';
const TRIANGLE = <path d="M6 1.2 11.3 10.8H.7Z" fill="currentColor" />;
const LOOKS: Readonly<Record<SignTone, { mark: string; text: string; fill: string; shape: ReactNode }>> = {
    bad: { mark: dash.bad, text: dash.badText, fill: tint(dash.bad, 15), shape: TRIANGLE },
    warn: { mark: dash.warn, text: dash.warnText, fill: tint(dash.warn, 15), shape: TRIANGLE },
    good: { mark: dash.goodText, text: dash.goodText, fill: tint(GOOD_MARK, 15), shape: <path d="m2 6.4 2.8 2.8L10 3.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /> },
    quiet: { mark: dash.ink2, text: dash.ink2, fill: dash.track, shape: <circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" /> },
};

/** The sign by itself: a shape as well as a colour. */
export const SignMark = ({ tone, size = 10 }: { tone: SignTone; size?: number }) => (
    <Box component="svg" aria-hidden data-ink viewBox="0 0 12 12" sx={{ width: size, height: size, flexShrink: 0, display: 'block', color: LOOKS[tone].mark }}>
        {LOOKS[tone].shape}
    </Box>
);

export interface SignChipProps {
    tone: SignTone;
    children: ReactNode;
    large?: boolean;
    tip?: string;
}

/** How something is doing, in a word. A quiet one has no sign. */
export function SignChip({ tone, children, large = false, tip }: SignChipProps) {
    const { text, fill } = LOOKS[tone];
    return (
        <Box
            component="span"
            data-tip={tip}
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
            {tone !== 'quiet' && <SignMark tone={tone} size={large ? 12 : 10} />}
            {children}
        </Box>
    );
}
