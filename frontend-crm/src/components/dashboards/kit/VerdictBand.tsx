import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { RowButton } from '@/components/pulse/kit/RowButton';
import { dash } from './dash';
import { SignMark, type SignTone } from './SignChip';

export interface VerdictReason {
    key: string;
    text: string;
    tone: SignTone;
    onClick: () => void;
}

export interface VerdictBandProps {
    title: string;
    /** The verdict itself, a large `SignChip`. */
    chip: ReactNode;
    /** What it is held against. */
    children?: ReactNode;
    /** Each goes to where the page says more about it. */
    reasons: readonly VerdictReason[];
}

/** How somebody or something is doing, and why: the first row of a card of numbers. */
export const VerdictBand = ({ title, chip, children, reasons }: VerdictBandProps) => (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 10px', px: '16px', py: '10px', borderBottom: `1px solid ${dash.line}` }}>
        <Box component="h2" sx={{ m: 0, fontSize: '0.79rem', fontWeight: 700, lineHeight: 1.35, color: dash.ink, ...sectionTitleCaseSx }}>
            {title}
        </Box>
        {chip}
        {children}
        {reasons.map(({ key, text, tone, onClick }) => (
            <RowButton key={key} label={`${text}. Show it`} onClick={onClick} sx={{ minHeight: 30, px: '11px', gap: '7px', fontSize: '0.8125rem', fontWeight: 500, color: dash.ink, maxWidth: '100%', whiteSpace: 'normal', textAlign: 'left' }}>
                <SignMark tone={tone} />
                {text}
            </RowButton>
        ))}
    </Box>
);

export const VerdictNote = ({ children }: { children: ReactNode }) => <Box sx={{ fontSize: '0.8125rem', color: dash.ink2 }}>{children}</Box>;
