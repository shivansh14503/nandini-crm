import { monthName } from '@/components/dashboards/kit/numbers';
import { VerdictBand, VerdictNote } from '@/components/dashboards/kit/VerdictBand';
import type { Health360, HealthReasonKind } from '@/types/customer360.types';
import { HealthChip } from './health/HealthChip';
import { LEVEL_WORD } from './words';

export interface HealthBandProps {
    health: Health360;
    /** Goes to where the page says more about a reason. */
    onReason: (kind: HealthReasonKind) => void;
}

/** How the customer is doing, and why. */
export const HealthBand = ({ health: { level, reasons, was }, onReason }: HealthBandProps) => (
    <VerdictBand title="Health" chip={<HealthChip level={level} large />} reasons={reasons.map(({ kind, serious, text }) => ({ key: text, text, tone: serious ? 'bad' : 'warn', onClick: () => onReason(kind) }))}>
        {level === 'new' && <VerdictNote>First month</VerdictNote>}
        {was && (
            <VerdictNote>
                was {LEVEL_WORD[was.level]} in {monthName(`${was.month}-01`)}
            </VerdictNote>
        )}
    </VerdictBand>
);
