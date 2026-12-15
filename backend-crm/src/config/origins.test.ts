import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isAppOrigin } from './origins.js';

/** Code review S3: only the CRM's own origins may call the API with the sign-in cookie. */
describe('isAppOrigin', () => {
    const CRM = 'https://crm.example.com';

    it('allows CLIENT_ORIGIN (a trailing slash in the setting is ignored) and pages on this machine', () => {
        assert.equal(isAppOrigin(CRM, `${CRM}/`, []), true);
        assert.equal(isAppOrigin('http://localhost:8007', CRM, []), true);
        assert.equal(isAppOrigin('http://127.0.0.1:3100', CRM, []), true);
    });

    it('allows the origins listed in CORS_ALLOWED_ORIGINS', () => {
        assert.equal(isAppOrigin('http://10.0.32.127:8007', CRM, ['http://10.0.32.127:8007/']), true);
    });

    it('refuses other office-network pages and other websites', () => {
        for (const origin of ['http://192.168.1.20', 'http://10.0.32.50:8080', 'https://evil.example', 'http://localhost.evil.example', 'null']) {
            assert.equal(isAppOrigin(origin, CRM, []), false, origin);
        }
        assert.equal(isAppOrigin(undefined, CRM, []), false);
    });
});
