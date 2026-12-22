import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { closedWonAtFor } from './opportunity.closedWon.js';

/** When an opportunity counts as won (Jira CRM-671). */

const TZ = 'Asia/Kolkata';
const now = new Date('2026-12-22T06:00:00.000Z');
const earlier = new Date('2026-11-03T09:30:00.000Z');
const at = (next: Parameters<typeof closedWonAtFor>[0], previous: Parameters<typeof closedWonAtFor>[1] = null) => closedWonAtFor(next, previous, now, TZ)?.toISOString() ?? null;

describe('closedWonAtFor', () => {
    it('is the moment the deal moves to Closed Won, whatever its Invoice Date', () => {
        assert.equal(at({ salesStage: 'Closed Won', invoiceDate: '2026-10-01' }, { salesStage: 'Negotiation', closedWonAt: null }), now.toISOString());
    });

    it('stays on later edits of a won deal', () => {
        assert.equal(at({ salesStage: 'Closed Won' }, { salesStage: 'Closed Won', closedWonAt: earlier }), earlier.toISOString());
    });

    it('goes when the deal is reopened or lost, and is set anew when it is won again', () => {
        assert.equal(at({ salesStage: 'Negotiation' }, { salesStage: 'Closed Won', closedWonAt: earlier }), null);
        assert.equal(at({ salesStage: 'Closed Lost' }, { salesStage: 'Closed Won', closedWonAt: earlier }), null);
        assert.equal(at({ salesStage: 'Closed Won' }, { salesStage: 'Negotiation', closedWonAt: null }), now.toISOString());
    });

    it('is the Invoice Date (business day) of a deal created already won, never a coming one', () => {
        assert.equal(at({ salesStage: 'Closed Won', invoiceDate: '2026-10-01' }), '2026-09-30T18:30:00.000Z');
        assert.equal(at({ salesStage: 'Closed Won', invoiceDate: '2027-01-05' }), now.toISOString());
        assert.equal(at({ salesStage: 'Closed Won', invoiceDate: '' }), now.toISOString());
    });

    it('is empty for a deal that is not won', () => {
        assert.equal(at({ salesStage: 'Qualification', invoiceDate: '2026-10-01' }), null);
    });
});
