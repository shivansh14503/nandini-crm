import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserSessionRecord } from '../auth/session.service.js';
import { toAdminSessionDtos } from './sessionsAdmin.dto.js';

const rec = (userId: number, jti: string, createdAt: string | null, lastSeenAt: string | null): UserSessionRecord => ({
    userId,
    jti,
    ip: '10.0.0.5',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    createdAt,
    expiresAt: '2026-12-02T18:00:00.000Z',
    lastSeenAt,
    endsAt: '2026-12-02T18:00:00.000Z',
    idleMinutes: 30,
});

describe('toAdminSessionDtos', () => {
    const owners = new Map([
        [5, { id: 5, username: 'asha.k', fullName: 'Asha Kapoor', role: 'Sales Executive', photo: { id: 'p1' } }],
        [1, { id: 1, username: 'admin', fullName: null, role: 'Admin' }],
    ]);

    it('names the person, marks the admin’s own session and lists the most recently active first', () => {
        const dtos = toAdminSessionDtos(
            [rec(5, 's1', '2026-12-02T08:00:00.000Z', '2026-12-02T09:00:00.000Z'), rec(1, 'mine', '2026-12-02T07:00:00.000Z', '2026-12-02T09:30:00.000Z'), rec(9, 'gone', '2026-12-02T09:45:00.000Z', null)],
            owners,
            { userId: 1, jti: 'mine' },
        );
        assert.deepEqual(
            dtos.map((d) => [d.id, d.name, d.current]),
            [
                ['gone', null, false],
                ['mine', 'admin', true],
                ['s1', 'Asha Kapoor', false],
            ],
        );
        assert.equal(dtos[2].device, 'Chrome on Windows');
        assert.equal(dtos[2].role, 'Sales Executive');
        assert.equal(dtos[2].idleMinutes, 30);
        assert.equal(dtos[2].photoUrl, '/api/user-photos/p1', 'the person’s profile photo');
        assert.equal(dtos[1].photoUrl, null);
        assert.equal(dtos[0].photoUrl, null, 'a removed user has none');
        assert.equal(dtos[2].impersonatedBy, null);
    });

    it('labels a session an admin opened as the person (Sign in as, SEC-11c)', () => {
        const [dto] = toAdminSessionDtos([{ ...rec(5, 'imp', '2026-12-02T08:00:00.000Z', null), impersonatorId: 1, impersonatorUsername: 'admin', impersonatorJti: 'mine' }], owners, {
            userId: 1,
            jti: 'mine',
        });
        assert.equal(dto.impersonatedBy, 'admin');
        assert.equal(dto.name, 'Asha Kapoor');
        assert.equal(dto.current, false);
    });
});
