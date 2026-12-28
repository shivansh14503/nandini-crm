import { dash, tint } from '@/components/dashboards/kit/dash';
import { GOOD_MARK, SignChip, SignMark, type SignTone } from '@/components/dashboards/kit/SignChip';
import type { HealthLevel } from '@/types/customer360.types';
import { LEVEL_WORD } from '../words';

const TONES: Readonly<Record<HealthLevel, SignTone>> = { risk: 'bad', watch: 'warn', good: 'good', new: 'quiet' };
const FILLS: Readonly<Record<HealthLevel, string>> = { risk: dash.bad, watch: dash.warn, good: tint(GOOD_MARK, 34), new: dash.prev };

/** What the part of a bar that stands for a level is filled with. */
export const levelFill = (level: HealthLevel) => FILLS[level];

/** The sign of a level. */
export const HealthMark = ({ level, size }: { level: HealthLevel; size?: number }) => <SignMark tone={TONES[level]} size={size} />;

/** How a customer is doing, in a word. */
export const HealthChip = ({ level, large }: { level: HealthLevel; large?: boolean }) => (
    <SignChip tone={TONES[level]} large={large}>
        {LEVEL_WORD[level]}
    </SignChip>
);
