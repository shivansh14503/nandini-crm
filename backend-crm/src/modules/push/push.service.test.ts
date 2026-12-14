import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { WebPushError } from 'web-push';
import { endpointHash, isGone, pushPayload } from './push.service.js';

describe('push helpers', () => {
    it('hashes an endpoint to 64 hex characters (the indexed column)', () => {
        assert.match(endpointHash('https://fcm.googleapis.com/fcm/send/abc'), /^[0-9a-f]{64}$/);
        assert.equal(endpointHash('https://a.example/x'), endpointHash('https://a.example/x'));
    });

    it('keeps the payload short: title, body and tag clipped', () => {
        const json = pushPayload({ title: 'T'.repeat(500), body: 'B'.repeat(2000), url: '/calendar?activity=a1', tag: 'k'.repeat(300) });
        const parsed = JSON.parse(json) as { title: string; body: string; url: string; tag: string };
        assert.equal(parsed.title.length, 120);
        assert.equal(parsed.body.length, 300);
        assert.equal(parsed.tag.length, 64);
        assert.equal(parsed.url, '/calendar?activity=a1');
        assert.ok(Buffer.byteLength(json) < 3000);
    });

    it('treats 404 / 410 as an unsubscribed browser, anything else as a failure', () => {
        const err = (status: number) => new WebPushError('x', status, {}, '', 'https://a.example');
        assert.equal(isGone(err(410)), true);
        assert.equal(isGone(err(404)), true);
        assert.equal(isGone(err(500)), false);
        assert.equal(isGone(new Error('timeout')), false);
    });
});

describe('pushSubject (CRM-484: no built-in sender)', () => {
    it("uses the CRM's sender address, else the CRM's own https address", async () => {
        const { pushSubject } = await import('./push.keys.js');
        if (process.env.WEB_PUSH_SUBJECT) return;
        assert.equal(pushSubject('crm@x.com', 'http://localhost:3000'), 'mailto:crm@x.com');
        assert.equal(pushSubject(null, 'http://crm.example.in:8007/'), 'https://crm.example.in:8007');
    });
});
