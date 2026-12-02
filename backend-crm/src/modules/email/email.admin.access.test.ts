import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { HttpError } from '../../utils/httpError.js';
import { assertMayEditTemplate } from './email.admin.service.js';
import { EMAIL_TEMPLATE_KEYS, EMAIL_TEMPLATES } from './email.templates.js';

describe('email templates that carry set-password links (SEC-10)', () => {
    afterEach(() => setSnapshotForTests(null));
    const roles = [
        { name: 'Admin', adminPanel: true, permissions: {} },
        { name: 'Channels', adminPanel: true, adminAreas: ['channels'], permissions: {} },
    ];
    const admin = { id: 1, username: 'admin', role: 'Admin' };
    const channels = { id: 2, username: 'chan', role: 'Channels' };

    it('only a full admin may edit or reset them; the other templates stay open to the Channels area', () => {
        setSnapshotForTests(roles);
        const linked = EMAIL_TEMPLATE_KEYS.filter((k) => EMAIL_TEMPLATES[k].hasLink);
        assert.ok(linked.length > 0);
        for (const key of EMAIL_TEMPLATE_KEYS) {
            assert.doesNotThrow(() => assertMayEditTemplate(key, admin));
            if (!EMAIL_TEMPLATES[key].hasLink) {
                assert.doesNotThrow(() => assertMayEditTemplate(key, channels));
                continue;
            }
            assert.throws(
                () => assertMayEditTemplate(key, channels),
                (err: unknown) => err instanceof HttpError && err.statusCode === 403 && err.code === 'ADMIN_AREA_NOT_HELD',
            );
        }
    });
});
