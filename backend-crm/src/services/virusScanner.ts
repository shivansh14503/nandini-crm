import net from 'node:net';

/**
 * Client for ClamAV's scanning daemon, clamd (CRM-344). The CRM talks to clamd over TCP (default port 3310), so the
 * scanner can run on the same machine (Windows or Linux) or in its own container. Two commands are used:
 *
 *   zINSTREAM  the file is sent in chunks (`<4-byte big-endian length><bytes>`, then a zero length); clamd answers
 *              `stream: OK`, `stream: <Signature> FOUND` or `<message> ERROR`;
 *   zVERSION   `ClamAV 1.4.1/27480/Tue Dec  8 09:25:02 2026`: engine, definitions version and their date (health).
 *
 * Commands start with `z` so replies end with a NUL byte. The file never touches the disk on the CRM side.
 */

export type ScanVerdict =
    | { result: 'clean' }
    | { result: 'infected'; signature: string }
    /** The scanner answered with an error (e.g. "INSTREAM size limit exceeded"). */
    | { result: 'error'; message: string };

export interface ScannerVersion {
    engine: string;
    /** Definitions (signature database) version, e.g. 27480; null when clamd didn't say. */
    definitions: number | null;
    /** When those definitions were published; null when clamd didn't say. */
    definitionsDate: Date | null;
}

export interface ClamdOptions {
    host: string;
    port: number;
    timeoutMs: number;
}

/** Thrown when clamd can't be reached or doesn't answer in time. Carries no file content. */
export class ScannerUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ScannerUnavailableError';
    }
}

const CHUNK_BYTES = 64 * 1024;

/** Parses an INSTREAM reply. Pure. */
export function parseScanReply(reply: string): ScanVerdict {
    const text = reply.replace(/\0+$/, '').trim();
    const body = text.replace(/^stream:\s*/i, '');
    if (/^OK$/i.test(body)) return { result: 'clean' };
    const found = /^(.*)\s+FOUND$/i.exec(body);
    if (found) return { result: 'infected', signature: found[1].trim() || 'Unknown' };
    return { result: 'error', message: body.replace(/\s*ERROR$/i, '').trim() || 'Unknown scanner error' };
}

/** Parses a VERSION reply. Pure. */
export function parseVersionReply(reply: string): ScannerVersion {
    const [engine = '', defs, date] = reply.replace(/\0+$/, '').trim().split('/');
    const definitions = defs && /^\d+$/.test(defs.trim()) ? Number(defs.trim()) : null;
    const parsed = date ? new Date(date.replace(/\s+/g, ' ').trim()) : null;
    return { engine: engine.trim(), definitions, definitionsDate: parsed && !Number.isNaN(parsed.getTime()) ? parsed : null };
}

/** Sends `command` (plus `payload` as INSTREAM chunks when given) and resolves with clamd's NUL-terminated reply. */
function talk(options: ClamdOptions, command: string, payload?: Buffer): Promise<string> {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host: options.host, port: options.port });
        const chunks: Buffer[] = [];
        let settled = false;
        const finish = (err: Error | null, reply?: string) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            if (err) reject(err);
            else resolve(reply ?? '');
        };
        socket.setTimeout(options.timeoutMs, () => finish(new ScannerUnavailableError(`The virus scanner did not answer within ${options.timeoutMs} ms.`)));
        socket.on('error', (err) => finish(new ScannerUnavailableError(`The virus scanner at ${options.host}:${options.port} can't be reached (${(err as NodeJS.ErrnoException).code ?? err.message}).`)));
        socket.on('data', (data: Buffer) => {
            chunks.push(data);
            const all = Buffer.concat(chunks);
            const end = all.indexOf(0);
            if (end >= 0) finish(null, all.subarray(0, end).toString('utf8'));
        });
        socket.on('end', () => finish(null, Buffer.concat(chunks).toString('utf8')));
        socket.on('connect', () => {
            socket.write(`z${command}\0`);
            if (payload) {
                for (let i = 0; i < payload.length; i += CHUNK_BYTES) {
                    const part = payload.subarray(i, i + CHUNK_BYTES);
                    const size = Buffer.alloc(4);
                    size.writeUInt32BE(part.length);
                    socket.write(size);
                    socket.write(part);
                }
                socket.write(Buffer.alloc(4));
            }
        });
    });
}

export const clamd = {
    /** Scans `data` in memory. Throws ScannerUnavailableError when clamd can't be reached or times out. */
    async scan(options: ClamdOptions, data: Buffer): Promise<ScanVerdict> {
        return parseScanReply(await talk(options, 'INSTREAM', data));
    },
    async version(options: ClamdOptions): Promise<ScannerVersion> {
        return parseVersionReply(await talk(options, 'VERSION'));
    },
};
