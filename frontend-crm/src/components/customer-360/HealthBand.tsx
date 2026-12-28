import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash } from '@/components/dashboards/kit/dash';
import { monthName } from '@/components/dashboards/kit/numbers';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { RowButton } from '@/components/pulse/kit/RowButton';
import type { Health360, HealthReasonKind } from '@/types/customer360.types';
import { HealthChip, HealthMark } from './health/HealthChip';
import { LEVEL_WORD } from './words';

export interface HealthBandProps {
    health: Health360;
    /** Goes to where the page says more about a reason. */
    onReason: (kind: HealthReasonKind) => void;
}

/** How the customer is doing, and why. */
export const HealthBand = ({ health: { level, reasons, was }, onReason }: HealthBandProps) => (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 10px', px: '16px', py: '10px', borderBottom: `1px solid ${dash.line}` }}>
        <Box component="h2" sx={{ m: 0, fontSize: '0.79rem', fontWeight: 700, lineHeight: 1.35, color: dash.ink, ...sectionTitleCaseSx }}>
            Health
        </Box>
        <HealthChip level={level} large />
        {level === 'new' && <Aside>First month</Aside>}
        {was && (
            <Aside>
                was {LEVEL_WORD[was.level]} in {monthName(`${was.month}-01`)}
            </Aside>
        )}
        {reasons.map(({ kind, serious, text }) => (
            <RowButton key={text} label={`${text}. Show it`} onClick={() => onReason(kind)} sx={{ minHeight: 30, px: '11px', gap: '7px', fontSize: '0.8125rem', fontWeight: 500, color: dash.ink, maxWidth: '100%', whiteSpace: 'normal', textAlign: 'left' }}>
                <HealthMark level={serious ? 'risk' : 'watch'} />
                {text}
            </RowButton>
        ))}
    </Box>
);

const Aside = ({ children }: { children: ReactNode }) => <Box sx={{ fontSize: '0.8125rem', color: dash.ink2 }}>{children}</Box>;
