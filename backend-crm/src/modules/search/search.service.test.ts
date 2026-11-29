import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { capMatches, MAX_IDS_PER_MODULE } from './search.service.js';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));

describe('capMatches', () => {
    it('counts every id when there are no more than the cap', () => {
        assert.deepEqual(capMatches([]), { ids: [], total: 0, more: false });
        const result = capMatches(rows(MAX_IDS_PER_MODULE));
        assert.equal(result.total, MAX_IDS_PER_MODULE);
        assert.equal(result.more, false);
        assert.equal(result.ids.length, MAX_IDS_PER_MODULE);
    });

    it('drops the extra id past the cap and flags more, keeping the order', () => {
        const result = capMatches(rows(MAX_IDS_PER_MODULE + 1));
        assert.equal(result.total, MAX_IDS_PER_MODULE);
        assert.equal(result.more, true);
        assert.equal(result.ids[0], 'r0');
        assert.equal(result.ids.at(-1), `r${MAX_IDS_PER_MODULE - 1}`);
    });
});
