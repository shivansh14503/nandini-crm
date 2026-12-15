import assert from 'node:assert/strict';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { HttpError } from './httpError.js';
import { readMultipartUpload } from './multipartUpload.js';

/** A real server: each test's form goes through Node's HTTP parser and busboy, as in the API. */
let server: Server;
let base = '';
const LIMITS: Record<string, number> = { small: 10, big: 1000 };

before(async () => {
    const app = express();
    app.post('/upload', async (req, res) => {
        try {
            const out = await readMultipartUpload(req, { fileField: 'file', maxBodyBytes: 4096, maxBytes: (f) => LIMITS[f.module ?? ''] ?? 100 });
            res.json({ fields: out.fields, file: out.file && { ...out.file, data: out.file.data.toString('latin1') } });
        } catch (err) {
            const e = err as HttpError;
            res.status(e.statusCode ?? 500).json({ message: e.message, code: e.code });
        }
    });
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((r) => server.close(() => r())));

const form = (parts: [string, string | Blob, string?][]) => {
    const fd = new FormData();
    for (const [name, value, fileName] of parts) {
        if (typeof value === 'string') fd.append(name, value);
        else fd.append(name, value, fileName);
    }
    return fd;
};
const post = async (body: FormData | string, headers?: Record<string, string>) => {
    const res = await fetch(`${base}/upload`, { method: 'POST', body, headers });
    return { status: res.status, body: (await res.json()) as Record<string, any> };
};

describe('readMultipartUpload (code review P3 step 1)', () => {
    it('reads the text fields and the file part as bytes, with the name and type the browser sent', async () => {
        const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);
        const { status, body } = await post(form([['module', 'big'], ['note', 'x'], ['file', new Blob([bytes], { type: 'application/pdf' }), 'po.pdf']]));
        assert.equal(status, 200);
        assert.deepEqual(body.fields, { module: 'big', note: 'x' });
        assert.equal(body.file.fileName, 'po.pdf');
        assert.equal(body.file.mimeType, 'application/pdf');
        assert.equal(body.file.truncated, false);
        assert.deepEqual([...Buffer.from(body.file.data, 'latin1')], [...bytes]);
    });

    it('stops keeping bytes at the limit of the fields read before the file, and says so', async () => {
        const small = await post(form([['module', 'small'], ['file', new Blob(['0123456789ABC']), 'a.txt']]));
        assert.equal(small.body.file.truncated, true);
        assert.equal(small.body.file.data, '0123456789');
        const fits = await post(form([['module', 'small'], ['file', new Blob(['0123456789']), 'a.txt']]));
        assert.equal(fits.body.file.truncated, false);
        // The module after the file can't widen the limit: the default applied while streaming.
        const late = await post(form([['file', new Blob(['x'.repeat(150)]), 'a.txt'], ['module', 'big']]));
        assert.equal(late.body.file.truncated, true);
        assert.equal(late.body.file.data.length, 100);
    });

    it('a form without the file part gives file null; a second file is refused', async () => {
        const none = await post(form([['module', 'big']]));
        assert.equal(none.body.file, null);
        const two = await post(form([['file', new Blob(['a']), 'a.txt'], ['file', new Blob(['b']), 'b.txt']]));
        assert.equal(two.status, 400);
        assert.match(two.body.message, /one file at a time/);
    });

    it('refuses a body that is not a multipart form, and one whose declared length is over the limit', async () => {
        const json = await post(JSON.stringify({ data: 'abc' }), { 'Content-Type': 'application/json' });
        assert.equal(json.status, 400);
        assert.match(json.body.message, /multipart/);
        const big = await post(form([['file', new Blob(['x'.repeat(5000)]), 'a.txt']]));
        assert.equal(big.status, 413);
        assert.equal(big.body.code, 'PAYLOAD_TOO_LARGE');
    });

    it('refuses a long text field and a broken form', async () => {
        const long = await post(form([['module', 'm'.repeat(2000)], ['file', new Blob(['a']), 'a.txt']]));
        assert.equal(long.status, 400);
        assert.match(long.body.message, /too long/);
        const broken = await post('--xx\r\nContent-Disposition: form-data; name="file"; filename="a"\r\n\r\nabc', { 'Content-Type': 'multipart/form-data; boundary=xx' });
        assert.equal(broken.status, 400);
    });

    it('cuts off a body sent without a length once it passes the limit', async () => {
        const port = (server.address() as AddressInfo).port;
        const outcome = await new Promise<string>((resolve) => {
            const req = httpRequest({ host: '127.0.0.1', port, path: '/upload', method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=xx', 'Transfer-Encoding': 'chunked' } }, (res) => {
                res.resume();
                resolve(`status ${res.statusCode}`);
            });
            req.on('error', () => resolve('connection closed'));
            req.write('--xx\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n\r\n');
            const chunk = 'x'.repeat(1024);
            let sent = 0;
            const pump = () => {
                while (sent < 64) {
                    sent++;
                    if (!req.write(chunk)) return req.once('drain', pump);
                }
                req.end('\r\n--xx--\r\n');
            };
            pump();
        });
        assert.ok(outcome === 'connection closed' || outcome === 'status 413', outcome);
    });
});
