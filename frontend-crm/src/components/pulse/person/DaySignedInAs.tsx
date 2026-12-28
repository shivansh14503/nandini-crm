import type { PulsePersonDay } from '@/types/pulseScreens.types';
import { fmtCount } from '@/utils/formats';
import { PulseCard } from '../kit/PulseCard';
import { TimesList } from '../signedInAs/TimesList';

const FIRST = 3;

export interface DaySignedInAsProps {
    data: Pick<PulsePersonDay, 'person' | 'signedInAs' | 'signedInAsTotal' | 'today' | 'asOf'>;
    back: string | null;
    own: boolean;
    stale: boolean;
}

/** When a person was signed in as somebody else on these days, or somebody else as them, with what was changed then. */
export function DaySignedInAs({ data: { person, signedInAs, signedInAsTotal, today, asOf }, back, own, stale }: DaySignedInAsProps) {
    const newest = signedInAs.length < signedInAsTotal ? `The newest ${fmtCount(signedInAs.length)} of ${fmtCount(signedInAsTotal)}. ` : '';
    return (
        <PulseCard title="Signed in as" hint={`${newest}When ${own ? 'you were' : `${person.name} was`} in somebody else’s account, or somebody else in ${own ? 'yours' : 'theirs'}. What was changed then isn’t counted on this page.`} stale={stale}>
            <TimesList times={signedInAs} today={today} asOf={asOf} back={back} first={FIRST} />
        </PulseCard>
    );
}
