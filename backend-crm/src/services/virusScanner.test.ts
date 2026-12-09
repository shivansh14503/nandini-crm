import assert from 'node:assert/strict';
import net from 'node:net';
import { after, before, describe, it } from 'node:test';
import { clamd, parseScanReply, parseVersionReply, ScannerUnavailableError } from './virusScanner.js';

/** The standard EICAR test string every antivirus reports (harmless, made for testing scanners). */
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

/** A tiny stand-in for clamd: decodes INSTREAM chunks and answers like the real daemon. */
function fakeClamd(): Promise<{ port: number; close: () => void; received: Buffer[] }> {
    const received: Buffer[] = [];
    return new Promise((resolve) => {
        const server = net.createServer((socket) => {
            let buffer = Buffer.alloc(0);
            socket.on('data', (data: Buffer) => {
                buffer = Buffer.concat([buffer, data]);
                if (buffer.subarray(0, 9).toString() === 'zVERSION\0') {
                    socket.end('ClamAV 1.4.1/27480/Tue Dec  8 09:25:02 2026\0');
                    return;
                }
                if (buffer.subarray(0, 10).toString() !== 'zINSTREAM\0') return;
                let offset = 10;
                const parts: Buffer[] = [];
                while (offset + 4 <= buffer.length) {
                    const size = buffer.readUInt32BE(offset);
                    if (size === 0) {
                        const file = Buffer.concat(parts);
                        received.push(file);
                        socket.end(file.includes(Buffer.from('EICAR')) ? 'stream: Win.Test.EICAR_HDB-1 FOUND\0' : 'stream: OK\0');
                        return;
                    }
                    if (offset + 4 + size > buffer.length) return;
                    parts.push(buffer.subarray(offset + 4, offset + 4 + size));
                    offset += 4 + size;
                }
            });
        });
        server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close(), received }));
    });
}

describe('ClamAV client (CRM-344)', () => {
    let fake: Awaited<ReturnType<typeof fakeClamd>>;
    before(async () => {
        fake = await fakeClamd();
    });
    after(() => fake.close());
    const options = () => ({ host: '127.0.0.1', port: fake.port, timeoutMs: 2000 });

    it('parses clamd replies', () => {
        assert.deepEqual(parseScanReply('stream: OK\0'), { result: 'clean' });
        assert.deepEqual(parseScanReply('stream: Win.Test.EICAR_HDB-1 FOUND\0'), { result: 'infected', signature: 'Win.Test.EICAR_HDB-1' });
        assert.deepEqual(parseScanReply('INSTREAM size limit exceeded. ERROR\0'), { result: 'error', message: 'INSTREAM size limit exceeded.' });
        const v = parseVersionReply('ClamAV 1.4.1/27480/Tue Dec  8 09:25:02 2026\0');
        assert.equal(v.engine, 'ClamAV 1.4.1');
        assert.equal(v.definitions, 27480);
        assert.ok(v.definitionsDate instanceof Date);
        assert.deepEqual(parseVersionReply('ClamAV 1.4.1'), { engine: 'ClamAV 1.4.1', definitions: null, definitionsDate: null });
    });

    it('streams a file in chunks and reads the verdict', async () => {
        const big = Buffer.alloc(200 * 1024, 7);
        assert.deepEqual(await clamd.scan(options(), big), { result: 'clean' });
        assert.deepEqual(fake.received.at(-1), big);
        assert.deepEqual(await clamd.scan(options(), Buffer.from(EICAR)), { result: 'infected', signature: 'Win.Test.EICAR_HDB-1' });
        assert.equal((await clamd.version(options())).definitions, 27480);
    });

    it('says the scanner is unavailable when nothing listens', async () => {
        const closed = await fakeClamd();
        closed.close();
        await assert.rejects(clamd.scan({ host: '127.0.0.1', port: closed.port, timeoutMs: 1000 }, Buffer.from('x')), ScannerUnavailableError);
    });
});
