import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { notificationsQuiet, runWithQuietNotifications } from './notification.quiet.js';
import { notifyActivityParticipants } from './notification.reminders.js';

describe('quiet notifications (mass update, DAT-03)', () => {
    it('is on only inside runWithQuietNotifications, across awaits', async () => {
        assert.equal(notificationsQuiet(), false);
        await runWithQuietNotifications(async () => {
            await Promise.resolve();
            assert.equal(notificationsQuiet(), true);
        });
        assert.equal(notificationsQuiet(), false);
    });

    it('stops the owner / invitee notifications of an activity write', async () => {
        const after = { id: 'act-1', assignedTo: 'ravi', updatedAt: new Date(), attendees: [] } as unknown as Parameters<typeof notifyActivityParticipants>[1];
        // The database is never reached: a throwing client proves it.
        const db = new Proxy(
            {},
            {
                get: () => {
                    throw new Error('database used');
                },
            },
        ) as Parameters<typeof notifyActivityParticipants>[3];
        const sent = await runWithQuietNotifications(() => notifyActivityParticipants(null, after, { id: 1, username: 'asha', role: 'Admin' }, db));
        assert.equal(sent, 0);
    });
});
