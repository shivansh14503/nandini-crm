import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { parseTrustProxy } from '../config/env.js';
import { compressionMiddleware } from './compression.js';

const BIG_JSON = { rows: Array.from({ length: 200 }, (_, i) => ({ id: i, name: `Lead number ${i}`, status: 'Open' })) };

let server: Server;
let base = '';

before(async () => {
    const app = express();
    app.use(compressionMiddleware());
    app.get('/json', (_req, res) => res.json(BIG_JSON));
    app.get('/tiny', (_req, res) => res.json({ ok: true }));
    app.get('/pdf', (_req, res) => res.type('application/pdf').send(Buffer.alloc(4096, 1)));
    app.get('/xlsx', (_req, res) =>
        res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(Buffer.alloc(4096, 1)),
    );
    app.get('/events', (_req, res) => {
        res.setHeader('Content-Type', 'text/event-stream');
        res.write(`data: ${'x'.repeat(2048)}\n\n`);
        res.end();
    });
    await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function get(path: string): Promise<Response> {
    return fetch(`${base}${path}`, { headers: { 'Accept-Encoding': 'gzip' } });
}

describe('compressionMiddleware', () => {
    it('gzips JSON of 1 KB and more', async () => {
        const res = await get('/json');
        assert.equal(res.headers.get('content-encoding'), 'gzip');
        assert.deepEqual(await res.json(), BIG_JSON);
    });

    it('leaves small responses alone', async () => {
        const res = await get('/tiny');
        assert.equal(res.headers.get('content-encoding'), null);
    });

    it('leaves already-compressed downloads alone', async () => {
        for (const path of ['/pdf', '/xlsx']) {
            const res = await get(path);
            assert.equal(res.headers.get('content-encoding'), null, path);
            assert.equal((await res.arrayBuffer()).byteLength, 4096, path);
        }
    });

    it('never compresses an event stream and tells proxies not to buffer or transform it', async () => {
        const res = await get('/events');
        assert.equal(res.headers.get('content-encoding'), null);
        assert.equal(res.headers.get('cache-control'), 'no-cache, no-transform');
        assert.equal(res.headers.get('x-accel-buffering'), 'no');
        assert.match(await res.text(), /^data: x+/);
    });
});

describe('parseTrustProxy', () => {
    it('defaults to one hop in production and the local proxy in development', () => {
        assert.equal(parseTrustProxy(undefined, true), 1);
        assert.equal(parseTrustProxy(undefined, false), 'loopback');
    });

    it('reads hop counts, booleans and address lists', () => {
        assert.equal(parseTrustProxy('2', true), 2);
        assert.equal(parseTrustProxy('false', true), false);
        assert.equal(parseTrustProxy('true', false), true);
        assert.equal(parseTrustProxy('loopback, 10.0.0.0/8', true), 'loopback, 10.0.0.0/8');
    });
});
