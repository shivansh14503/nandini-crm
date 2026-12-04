import type { OnWarn } from '../duplicatePolicy.js';
import type { DupAction, DupModule } from '../core/rules.js';
import type { MatchKind } from './normalise.js';

/**
 * Duplicate rules (DAT-01): which of a save's matches refuse it. Block wins. A warn match passes when the policy
 * accepts it (`accept`: an import set to "Create it anyway", the seed) or the user acknowledged it (`ackOk`). `allow`
 * matches never reach here. Pure.
 */

export interface DecidableHit {
    rule: { id: string; action: DupAction };
    target: { module: DupModule; matchedField: string };
    matchKind: MatchKind;
}

export interface Decision<H> {
    blocks: H[];
    unackedWarns: H[];
    /** Warn matches the save goes ahead with: audited on the save's own entry. */
    acknowledged: H[];
}

export function decide<H extends DecidableHit>(hits: readonly H[], policy: { onWarn: OnWarn }, ackOk: (hit: H) => boolean): Decision<H> {
    const decision: Decision<H> = { blocks: [], unackedWarns: [], acknowledged: [] };
    for (const hit of hits) {
        if (hit.rule.action === 'block') {
            decision.blocks.push(hit);
            continue;
        }
        if (hit.rule.action !== 'warn') continue;
        if (policy.onWarn === 'accept' || ackOk(hit)) decision.acknowledged.push(hit);
        else decision.unackedWarns.push(hit);
    }
    return decision;
}
