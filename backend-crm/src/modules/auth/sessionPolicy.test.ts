import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { ENV } from '../../config/env.js';
import { settingsService } from '../settings/settings.service.js';
import { loadSessionRules, SESSION_POLICY_SETTING, sessionLengthSeconds } from './sessionPolicy.js';

afterEach(() => mock.restoreAll());

describe('session length (SEC-02)', () => {
    it('keeps exactly SESSION_TTL_SECONDS until an admin saves rules (not rounded to whole hours)', async () => {
        mock.method(settingsService, 'read', async () => SESSION_POLICY_SETTING.defaultValue());
        assert.equal(sessionLengthSeconds(await loadSessionRules('Sales')), ENV.SESSION_TTL_SECONDS);
    });

    it('keeps it too when the rules cannot be read', async () => {
        mock.method(settingsService, 'read', async () => {
            throw new Error('database down');
        });
        assert.equal(sessionLengthSeconds(await loadSessionRules('Sales')), ENV.SESSION_TTL_SECONDS);
    });

    it('uses the saved longest session once an admin saved rules', async () => {
        const saved = { maxSessions: 0, atLimit: 'signOutOldest' as const, idleMinutes: 0, longestSessionHours: 3 };
        mock.method(settingsService, 'read', async () => ({ everyone: { ...saved }, roles: {} }));
        assert.equal(sessionLengthSeconds(await loadSessionRules('Sales')), 3 * 3600);
    });
});
