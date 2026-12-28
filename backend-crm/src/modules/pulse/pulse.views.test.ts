import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { beginsVisitIn, viewDto, VISIT_SECONDS } from './pulse.views.js';

const row = (over: object = {}) => ({
    id: 7n,
    createdAt: new Date('2026-12-26T05:00:00Z'),
    changedBy: 'meera',
    impersonatedBy: null,
    entityType: 'PulseView',
    entityId: '*',
    changesJson: null as string | null,
    ipAddress: '10.0.0.5',
    ...over,
});
const nameOf = (username: string, name?: string | null) => ({ username, name: name ?? username.toUpperCase(), photoUrl: null });

describe('one entry per visit', () => {
    it('goes on while the same is asked for again in time, however long that lasts', () => {
        const memory = new Map<string, number>();
        const step = (VISIT_SECONDS - 1) * 1000;
        assert.equal(beginsVisitIn(memory, 'a', 0), true);
        assert.equal(beginsVisitIn(memory, 'a', step), false);
        assert.equal(beginsVisitIn(memory, 'a', step * 2), false);
        assert.equal(beginsVisitIn(memory, 'b', step * 2), true);
        assert.equal(beginsVisitIn(memory, 'a', step * 2 + VISIT_SECONDS * 1000), true);
    });
});

describe('the list of views', () => {
    it('says whose day was opened, by the name it had then when the person is gone', () => {
        const item = viewDto(row({ entityId: 'asha', changesJson: '{"screen":"day","name":"Asha Rao","day":"2026-12-24"}' }), nameOf);
        assert.deepEqual([item.screen, item.person?.name, item.from, item.to, item.people], ['day', 'Asha Rao', '2026-12-24', '2026-12-24', null]);
        const several = viewDto(row({ entityId: 'asha', changesJson: '{"screen":"day","name":"Asha Rao","from":"2026-12-01","to":"2026-12-24"}' }), nameOf);
        assert.deepEqual([several.from, several.to], ['2026-12-01', '2026-12-24']);
    });

    it('says who was pinged, and whose places were opened', () => {
        const ping = viewDto(row({ entityId: 'asha', changesJson: '{"screen":"ping","name":"Asha Rao"}' }), nameOf);
        assert.deepEqual([ping.screen, ping.person?.name, ping.from], ['ping', 'Asha Rao', null]);
        assert.equal(viewDto(row({ entityId: 'asha', changesJson: '{"screen":"places","name":"Asha Rao","from":"2026-12-24","to":"2026-12-24"}' }), nameOf).screen, 'places');
        assert.equal(viewDto(row({ changesJson: '{"screen":"location","team":null,"people":9}' }), nameOf).person, null);
    });

    it('says how many people a screen showed, and whose team', () => {
        const item = viewDto(row({ changesJson: '{"screen":"team","team":"ravi","people":4,"from":"2026-12-01","to":"2026-12-07"}' }), nameOf);
        assert.deepEqual([item.screen, item.person, item.team?.username, item.people, item.from, item.to], ['team', null, 'ravi', 4, '2026-12-01', '2026-12-07']);
    });

    it('tells the other screens about several people from the Team numbers', () => {
        for (const screen of ['overview', 'exports', 'signed-in-as', 'location']) assert.equal(viewDto(row({ changesJson: JSON.stringify({ screen, team: null, people: 9 }) }), nameOf).screen, screen);
        assert.equal(viewDto(row({ changesJson: '{"screen":"usage","team":null,"people":9,"from":"2026-11-27","to":"2026-12-26"}' }), nameOf).screen, 'usage');
        assert.equal(viewDto(row({ changesJson: '{"screen":"neglected","team":null,"people":9}' }), nameOf).screen, 'neglected');
    });

    it('lists an export with its rows, and who was signed in as the viewer', () => {
        const item = viewDto(row({ entityType: 'ListExport', entityId: 'pulse', impersonatedBy: 'admin', changesJson: '{"module":"pulse","rows":12}' }), nameOf);
        assert.deepEqual([item.screen, item.rows, item.people, item.impersonatedBy?.username], ['export', 12, null, 'admin']);
    });
});
