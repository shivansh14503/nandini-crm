import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DupAction, DupModule } from '../core/rules.js';
import { decide, type DecidableHit } from './decide.js';
import type { MatchKind } from './normalise.js';

const hit = (id: string, action: DupAction, module: DupModule, matchKind: MatchKind = 'exact', matchedField = 'mobile'): DecidableHit & { name: string } => ({
    name: `${id}:${module}:${matchKind}:${matchedField}`,
    rule: { id, action },
    target: { module, matchedField },
    matchKind,
});
const names = (list: { name: string }[]) => list.map((h) => h.name);

describe('decide', () => {
    it('lets a block win over warn matches, whatever is acknowledged', () => {
        const hits = [hit('organizations.name', 'block', 'organizations'), hit('organizations.gstNumber', 'warn', 'organizations')];
        const d = decide(hits, { onWarn: 'refuse' }, () => true);
        assert.deepEqual(names(d.blocks), ['organizations.name:organizations:exact:mobile']);
        assert.deepEqual(names(d.acknowledged), ['organizations.gstNumber:organizations:exact:mobile']);
    });

    it('acknowledges only the warn matches a token covers', () => {
        const a = hit('contacts.mobile', 'warn', 'contacts');
        const b = hit('contacts.mobile', 'warn', 'leads');
        const d = decide([a, b], { onWarn: 'refuse' }, (h) => h === a);
        assert.deepEqual(d.acknowledged, [a]);
        assert.deepEqual(d.unackedWarns, [b]);
        assert.deepEqual(d.blocks, []);
    });

    it('accepts every warn match under accept', () => {
        const d = decide([hit('leads.email', 'warn', 'contacts'), hit('leads.mobile', 'warn', 'leads')], { onWarn: 'accept' }, () => false);
        assert.equal(d.acknowledged.length, 2);
        assert.equal(d.unackedWarns.length, 0);
    });

    it('never refuses an allow match', () => {
        const d = decide([hit('r_0000000000', 'allow', 'contacts')], { onWarn: 'refuse' }, () => false);
        assert.deepEqual([d.blocks, d.unackedWarns, d.acknowledged], [[], [], []]);
    });
});
